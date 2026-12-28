import os
from pathlib import Path
import re
from typing import Optional
from urllib.parse import quote
import warnings

import joblib
import numpy as np
import pandas as pd
import requests
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from sklearn.metrics.pairwise import cosine_similarity

warnings.filterwarnings("ignore", category=UserWarning)

BASE_DIR = Path(__file__).resolve().parent
DATASET_PATH = BASE_DIR / "final_dataset.csv"
MODEL_PATH = BASE_DIR / "SWARALAYA_Recommendation_Model.pkl"
FRONTEND_DIR = BASE_DIR / "frontend"

app = FastAPI(
    title="SWARALAYA API",
    description="Indian Music Trend & Mood Analysis and Cosine-Similarity Recommendation Engine",
    version="1.0.0",
)

app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


# ---------------------------------------------------------------------------
# Load Dataset & Pre-Trained Model Artifacts (Read-Only)
# ---------------------------------------------------------------------------
df = pd.read_csv(DATASET_PATH)

# Clean safe copies for JSON serialization without mutating source CSV
df["artwork_url"] = df["artwork_url"].where(df["artwork_url"].notna(), None)
df["track_url"] = df["track_url"].where(df["track_url"].notna(), None)
df["mood_category"] = df["mood_category"].fillna("Unknown")

model_artifacts = joblib.load(MODEL_PATH)
music_model = model_artifacts["model"]
scaler = model_artifacts["scaler"]
audio_features = model_artifacts["audio_features"]
recommendation_data = model_artifacts["recommendation_data"].copy().reset_index(drop=True)

# Impute any missing audio features with column median before scaling (matches notebook Step 38)
audio_df = recommendation_data[audio_features].copy()
audio_df = audio_df.fillna(audio_df.median())
audio_scaled = scaler.transform(audio_df)

# Lookup map from track_id -> row index in recommendation_data and df
rec_idx_by_id = {
    tid: idx for idx, tid in enumerate(recommendation_data["track_id"].tolist())
}
meta_cols = [
    "track_id",
    "popularity",
    "artwork_url",
    "track_url",
    "album_name",
    "mood_category",
    "year",
]
meta_lookup = df[meta_cols].drop_duplicates(subset=["track_id"]).set_index("track_id")


def serialize_song_row(row: pd.Series, similarity_score: Optional[float] = None) -> dict:
    """Convert a DataFrame row into a JSON-safe song dictionary."""
    def safe_float(val, digits=4):
        if pd.isna(val):
            return 0.0
        return round(float(val), digits)

    def safe_str(val):
        return "" if pd.isna(val) else str(val)

    def safe_opt_str(val):
        return None if pd.isna(val) else str(val)

    item = {
        "track_id": safe_str(row.get("track_id")),
        "track_name": safe_str(row.get("track_name")),
        "artist_name": safe_str(row.get("artist_name")),
        "album_name": safe_opt_str(row.get("album_name")),
        "language": safe_str(row.get("language")),
        "mood": safe_str(row.get("mood")),
        "mood_category": safe_opt_str(row.get("mood_category")),
        "popularity": int(row["popularity"]) if pd.notna(row.get("popularity")) else 0,
        "artwork_url": safe_opt_str(row.get("artwork_url")),
        "track_url": safe_opt_str(row.get("track_url")),
        "energy": safe_float(row.get("energy")),
        "danceability": safe_float(row.get("danceability")),
        "acousticness": safe_float(row.get("acousticness")),
        "valence": safe_float(row.get("valence")),
    }
    if similarity_score is not None:
        item["similarity_score"] = round(float(similarity_score), 2)
    return item


def enrich_recommendations(rec_subset: pd.DataFrame) -> list[dict]:
    """Attach popularity, artwork_url, track_url, and mood_category to recommendation rows."""
    joined = rec_subset.join(meta_lookup, on="track_id", rsuffix="_meta")
    results = []
    for _, row in joined.iterrows():
        sim = row.get("similarity_score", None)
        results.append(serialize_song_row(row, similarity_score=sim))
    return results


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/", include_in_schema=False)
def serve_index():
    return FileResponse(str(FRONTEND_DIR / "index.html"))


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "SWARALAYA",
        "dataset_rows": int(len(df)),
        "model_loaded": music_model is not None and scaler is not None,
    }


@app.get("/api/overview")
def get_overview():
    languages = sorted(df["language"].dropna().unique().tolist())
    moods = df["mood"].value_counts().index.tolist()
    mood_categories = [
        c for c in df["mood_category"].value_counts().index.tolist() if c != "Unknown"
    ]
    return {
        "total_songs": int(len(df)),
        "total_artists": int(df["artist_name"].nunique()),
        "languages": languages,
        "moods": moods,
        "mood_categories": mood_categories,
        "model_loaded": True,
        "model_features": audio_features,
    }


@app.get("/api/languages")
def get_languages():
    grouped = (
        df.groupby("language")
        .agg(
            count=("track_id", "count"),
            avg_popularity=("popularity", "mean"),
        )
        .sort_values(by="count", ascending=False)
        .reset_index()
    )
    items = [
        {
            "language": row["language"],
            "count": int(row["count"]),
            "avg_popularity": round(float(row["avg_popularity"]), 1),
        }
        for _, row in grouped.iterrows()
    ]
    return {"languages": items}


@app.get("/api/moods")
def get_moods():
    mood_counts = df["mood"].value_counts()
    cat_counts = df[df["mood_category"] != "Unknown"]["mood_category"].value_counts()
    return {
        "moods": [{"label": k, "count": int(v)} for k, v in mood_counts.items()],
        "mood_categories": [{"label": k, "count": int(v)} for k, v in cat_counts.items()],
    }


@app.get("/api/popular")
def get_popular(
    language: Optional[str] = Query(default=None),
    limit: int = Query(default=8, ge=1, le=50),
):
    subset = df
    if language and language.lower() != "all":
        subset = subset[subset["language"].str.lower() == language.lower()]
    top = subset.sort_values(by="popularity", ascending=False).head(limit)
    return {"songs": [serialize_song_row(row) for _, row in top.iterrows()]}


@app.get("/api/analytics")
def get_analytics():
    lang_df = (
        df.groupby("language")
        .agg(
            count=("track_id", "count"),
            avg_popularity=("popularity", "mean"),
        )
        .sort_values(by="count", ascending=False)
        .reset_index()
    )
    language_distribution = [
        {
            "language": r["language"],
            "count": int(r["count"]),
            "avg_popularity": round(float(r["avg_popularity"]), 2),
        }
        for _, r in lang_df.iterrows()
    ]

    mood_counts = df["mood"].value_counts()
    mood_distribution = [{"label": k, "count": int(v)} for k, v in mood_counts.items()]

    # Popularity histogram in 10-point buckets
    bins = list(range(0, 101, 10))
    counts, edges = np.histogram(df["popularity"].dropna(), bins=bins)
    popularity_histogram = [
        {"bucket": f"{int(edges[i])}-{int(edges[i + 1])}", "count": int(counts[i])}
        for i in range(len(counts))
    ]

    # Audio features by language
    af_cols = ["energy", "danceability", "acousticness", "valence"]
    af_df = df.groupby("language")[af_cols].mean().round(3).reset_index()
    audio_features_by_language = [
        {
            "language": r["language"],
            "energy": float(r["energy"]),
            "danceability": float(r["danceability"]),
            "acousticness": float(r["acousticness"]),
            "valence": float(r["valence"]),
        }
        for _, r in af_df.iterrows()
    ]

    return {
        "language_distribution": language_distribution,
        "mood_distribution": mood_distribution,
        "popularity_histogram": popularity_histogram,
        "audio_features_by_language": audio_features_by_language,
    }


@app.get("/api/songs/by-language")
def get_songs_by_language(
    language: str = Query(...),
    sort_by: str = Query(default="popularity"),
    limit: int = Query(default=12, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
):
    allowed_sorts = {"popularity", "valence", "energy", "danceability"}
    sort_col = sort_by if sort_by in allowed_sorts else "popularity"

    filtered = df[df["language"].str.lower() == language.lower()]
    total = int(len(filtered))
    sliced = filtered.sort_values(by=sort_col, ascending=False).iloc[offset : offset + limit]
    return {
        "total": total,
        "songs": [serialize_song_row(row) for _, row in sliced.iterrows()],
    }


@app.get("/api/songs/by-mood")
def get_songs_by_mood(
    mood: str = Query(...),
    mood_type: str = Query(default="mood"),
    language: Optional[str] = Query(default=None),
    limit: int = Query(default=8, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
):
    col = "mood_category" if mood_type == "mood_category" else "mood"
    filtered = df[df[col].str.lower() == mood.lower()]
    if language:
        filtered = filtered[filtered["language"].str.lower() == language.lower()]
    total = int(len(filtered))
    sliced = filtered.sort_values(by="popularity", ascending=False).iloc[offset : offset + limit]
    return {
        "total": total,
        "songs": [serialize_song_row(row) for _, row in sliced.iterrows()],
    }


@app.get("/api/search")
def search_songs(
    q: str = Query(default=""),
    search_by: str = Query(default="all"),
    language: Optional[str] = Query(default=None),
    limit: int = Query(default=16, ge=1, le=50),
):
    subset = df
    if language:
        subset = subset[subset["language"].str.lower() == language.lower()]

    query = q.strip().lower()
    if query:
        title_match = subset["track_name"].str.lower().str.contains(query, na=False, regex=False)
        artist_match = subset["artist_name"].str.lower().str.contains(query, na=False, regex=False)
        if search_by == "title":
            subset = subset[title_match]
        elif search_by == "artist":
            subset = subset[artist_match]
        else:
            subset = subset[title_match | artist_match]

    total = int(len(subset))
    top = subset.sort_values(by="popularity", ascending=False).head(limit)
    return {
        "total": total,
        "songs": [serialize_song_row(row) for _, row in top.iterrows()],
    }


@app.get("/api/song/{track_id}")
def get_song_by_id(track_id: str):
    matches = df[df["track_id"] == track_id]
    if matches.empty:
        raise HTTPException(status_code=404, detail="Track not found.")
    return serialize_song_row(matches.iloc[0])


# In-memory artwork cache so each track is looked up at most once
artwork_cache: dict[str, Optional[str]] = {}


def _clean_search_term(title: str, artist: str) -> str:
    clean_title = re.sub(r"\s*\(From.*?\)|\s*-\s*From.*$", "", title or "", flags=re.IGNORECASE).strip()
    primary_artist = (artist or "").split(",")[0].strip()
    return f"{clean_title} {primary_artist}".strip()


def _fallback_cover_svg(title: str) -> Response:
    letter = (title or "S").strip()[:1].upper()
    if not letter.isalnum():
        letter = "♪"
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">'
        '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%" stop-color="#7c3aed"/>'
        '<stop offset="55%" stop-color="#ec4899"/>'
        '<stop offset="100%" stop-color="#ff8a3d"/>'
        '</linearGradient></defs>'
        '<rect width="300" height="300" rx="36" fill="url(#g)"/>'
        '<circle cx="150" cy="150" r="88" fill="rgba(255,255,255,0.12)"/>'
        '<text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" '
        'fill="#ffffff" font-family="sans-serif" font-size="112" font-weight="800">'
        f'{letter}</text></svg>'
    )
    return Response(
        content=svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/api/artwork")
def get_song_artwork(track_id: str = Query(...)):
    matches = df[df["track_id"] == track_id]
    title = ""
    artist = ""
    if not matches.empty:
        row = matches.iloc[0]
        title = "" if pd.isna(row.get("track_name")) else str(row.get("track_name"))
        artist = "" if pd.isna(row.get("artist_name")) else str(row.get("artist_name"))

    if track_id in artwork_cache:
        cached = artwork_cache[track_id]
        if cached:
            return RedirectResponse(
                url=cached,
                status_code=302,
                headers={"Cache-Control": "public, max-age=86400"},
            )
        return _fallback_cover_svg(title)

    query = _clean_search_term(title, artist)
    resolved: Optional[str] = None
    if query:
        try:
            resp = requests.get(
                "https://itunes.apple.com/search",
                params={"term": query, "entity": "song", "limit": 1, "country": "IN"},
                timeout=4,
            )
            if resp.status_code == 200:
                results = resp.json().get("results") or []
                if results and results[0].get("artworkUrl100"):
                    resolved = results[0]["artworkUrl100"].replace("100x100bb.jpg", "300x300bb.jpg")
        except Exception:
            resolved = None

    artwork_cache[track_id] = resolved
    if resolved:
        return RedirectResponse(
            url=resolved,
            status_code=302,
            headers={"Cache-Control": "public, max-age=86400"},
        )
    return _fallback_cover_svg(title)


@app.get("/api/recommend")
def recommend_tracks(
    track_id: Optional[str] = Query(default=None),
    song_name: Optional[str] = Query(default=None),
    mode: str = Query(default="similar"),
    language: Optional[str] = Query(default=None),
    mood: Optional[str] = Query(default=None),
    limit: int = Query(default=9, ge=1, le=30),
):
    seed_pos = None
    if track_id and track_id in rec_idx_by_id:
        seed_pos = rec_idx_by_id[track_id]
    elif song_name:
        clean_name = song_name.split(" — ")[0].strip().lower()
        exact = recommendation_data[
            recommendation_data["track_name"].str.lower() == clean_name
        ]
        if exact.empty:
            exact = recommendation_data[
                recommendation_data["track_name"].str.lower().str.contains(clean_name, na=False, regex=False)
            ]
        if not exact.empty:
            seed_pos = int(exact.index[0])

    if seed_pos is None:
        raise HTTPException(
            status_code=404,
            detail="Seed song not found in SWARALAYA recommendation index.",
        )

    seed_row = recommendation_data.iloc[seed_pos]
    seed_track_id = seed_row["track_id"]
    seed_meta_row = df[df["track_id"] == seed_track_id].iloc[0]

    if mode == "similar":
        distances, indices = music_model.kneighbors(
            audio_scaled[seed_pos].reshape(1, -1),
            n_neighbors=min(100, len(recommendation_data)),
        )
        results = recommendation_data.iloc[indices[0]].copy()
        results["similarity_score"] = (1.0 - distances[0]) * 100.0
        results = results[results["track_id"] != seed_track_id]
        results = results.drop_duplicates(subset=["track_name", "artist_name"]).head(limit)
    else:
        mask = pd.Series(True, index=recommendation_data.index)
        if mode in ("language", "combined") and language:
            mask &= recommendation_data["language"].str.lower() == language.lower()
        if mode in ("mood", "combined") and mood:
            mask &= recommendation_data["mood"].str.lower() == mood.lower()

        candidate_positions = np.flatnonzero(mask.to_numpy())
        candidate_positions = candidate_positions[candidate_positions != seed_pos]

        if len(candidate_positions) == 0:
            return {
                "seed_track": serialize_song_row(seed_meta_row),
                "recommendations": [],
            }

        scores = cosine_similarity(
            audio_scaled[seed_pos].reshape(1, -1),
            audio_scaled[candidate_positions],
        )[0]

        results = recommendation_data.iloc[candidate_positions].copy()
        results["similarity_score"] = scores * 100.0
        results = (
            results.sort_values(by="similarity_score", ascending=False)
            .drop_duplicates(subset=["track_name", "artist_name"])
            .head(limit)
        )

    return {
        "seed_track": serialize_song_row(seed_meta_row),
        "recommendations": enrich_recommendations(results),
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("app:app", host="0.0.0.0", port=port)
