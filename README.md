# SWARALAYA — Indian Music Trend & Mood Analysis

> **Every Language. Every Mood. One Musical Universe.**

SWARALAYA is a full-stack music discovery, analytics, and content-based recommendation platform built on a real Spotify Indian music dataset (`18,952` tracks across **Tamil**, **Hindi**, **Telugu**, and **Malayalam**).

---

## Project Architecture

```text
SWARALAYA/
├── app.py                              # FastAPI backend + model inference + static hosting
├── final_dataset.csv                   # Original Spotify Indian music dataset (read-only)
├── SWARALAYA_Recommendation_Model.pkl  # Pre-trained StandardScaler + Cosine NearestNeighbors (read-only)
├── SWARALAYA.ipynb                     # Original EDA, mood classification & model notebook (read-only)
├── requirements.txt                    # Python dependencies
├── README.md                           # Documentation & setup guide
└── frontend/
    ├── index.html                      # Semantic multi-section UI
    ├── styles.css                      # Violet/lavender/coral/orange design system & responsive layout
    └── app.js                          # Interactive controller, Chart.js analytics & API integration
```

---

## Features

1. **Landing / Hero**: Animated cosmic-violet & coral gradient stage, interactive mouse-tracking radial light, and a 3D-tilting vinyl centerpiece.
2. **Overview Telemetry**: Live dataset statistics (`18,952` songs, `6,350` unique artists, `4` languages, `3` core moods / `4` energy-valence quadrants) and top popular tracks filterable by language.
3. **Language Explorer**: Interactive cards for Tamil, Hindi, Telugu, and Malayalam with song counts, average popularity, sorting (`popularity`, `valence`, `energy`, `danceability`), and pagination.
4. **Mood Explorer**: Switch between Core Moods (`Happy`, `Neutral`, `Sad`) and Energy-Valence Quadrants (`Happy & Energetic`, `Happy & Calm`, `Sad & Energetic`, `Sad & Calm`) with optional language filtering.
5. **Music Analytics**: Five interactive Chart.js visualizations powered by live dataset aggregations:
   - Audio Feature Profile by Language (`energy`, `danceability`, `acousticness`, `valence`)
   - Language Distribution
   - Mood Distribution
   - Average Popularity by Language
   - Popularity Distribution Histogram
6. **Song Discovery & Search**: Case-insensitive search by song title, artist name, or both, with language filtering, Spotify track links, artwork rendering, and empty-state handling.
7. **Cosine Similarity Recommendation Engine**: Uses the pre-trained `SWARALAYA_Recommendation_Model.pkl` (`StandardScaler` + `NearestNeighbors(metric='cosine', algorithm='brute')` over 9 audio features) with four modes:
   - **Similar Songs**
   - **Language-Based**
   - **Mood-Based**
   - **Language + Mood Combined**
   - Distinguishes duplicate song titles by artist and `track_id`, and displays percentage similarity scores.
8. **About SWARALAYA**: Explains project objective, dataset preprocessing, EDA, mood classification, content-based filtering, KNN cosine similarity, and tech stack.

---

## Dependencies

- Python 3.11+
- `fastapi`
- `uvicorn`
- `pandas`
- `scikit-learn`
- `joblib`
- `numpy`

---

## Setup & Running Locally

1. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

2. **Start the FastAPI server** (serves both the API and the frontend):
   ```bash
   python app.py
   ```
   *(Or `uvicorn app:app --host 0.0.0.0 --port 8000`)*

3. **Open in browser**:
   Visit `http://127.0.0.1:8000`

---

## Deploying to Render (Single Web Service)

SWARALAYA is configured to run as a single **Render Web Service** where FastAPI serves both `/api/*` endpoints and the static frontend (`/` and `/static/*`).

1. **Push your repository to GitHub** (`https://github.com/adityaaaaaw/SWARALAYA`).
2. In the **Render Dashboard**, click **New + → Web Service** and connect the `SWARALAYA` repository.
3. Configure the service settings:
   - **Runtime**: `Python 3`
   - **Branch**: `main`
   - **Build Command**:
     ```bash
     pip install -r requirements.txt
     ```
   - **Start Command**:
     ```bash
     uvicorn app:app --host 0.0.0.0 --port $PORT
     ```
   - **Health Check Path**: `/health`
4. Click **Create Web Service**. Render will automatically inject the `PORT` environment variable, install dependencies from `requirements.txt`, load `final_dataset.csv` and `SWARALAYA_Recommendation_Model.pkl`, and serve the application at your `.onrender.com` URL.

---

## API Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /health` | Service health check (status, dataset row count, model loaded state) |
| `GET /api/overview` | Total songs, unique artists, languages, and mood categories |
| `GET /api/languages` | Song counts and average popularity per language |
| `GET /api/moods` | Counts for core moods and energy-valence mood categories |
| `GET /api/popular` | Top popular songs (optional `language`, `limit`) |
| `GET /api/analytics` | Aggregated data for all 5 analytics charts |
| `GET /api/songs/by-language` | Paginated & sortable tracks for a language |
| `GET /api/songs/by-mood` | Paginated tracks for a mood or mood category |
| `GET /api/search` | Case-insensitive title/artist search with language filter |
| `GET /api/song/{track_id}` | Single track details & audio DNA |
| `GET /api/recommend` | Similar, language, mood, or combined recommendations using the saved model |
