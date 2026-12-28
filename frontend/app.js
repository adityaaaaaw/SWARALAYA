/* ==========================================================================
   SWARALAYA — Interactive Frontend Controller
   ========================================================================== */

const API_BASE = '';

const state = {
  overview: null,
  languages: [],
  moods: { mood: [], mood_category: [] },
  activeLanguage: 'Tamil',
  languageOffset: 0,
  languageSort: 'popularity',
  activeMoodType: 'mood',
  activeMoodValue: 'Happy',
  moodOffset: 0,
  moodLangFilter: '',
  searchMode: 'all',
  recMode: 'similar',
  selectedSeedTrack: null,
  charts: {},
};

/* --------------------------------------------------------------------------
   1. Interactive Mouse Radial Glow, 3D Vinyl Tilt & Active Nav Highlight
   -------------------------------------------------------------------------- */
function initInteractiveEffects() {
  const glow = document.getElementById('mouse-glow');
  const vinyl = document.getElementById('vinyl-3d-wrap');

  window.addEventListener('pointermove', (e) => {
    if (glow) {
      glow.style.setProperty('--mx', `${e.clientX}px`);
      glow.style.setProperty('--my', `${e.clientY}px`);
    }
    if (vinyl && window.innerWidth > 860) {
      const rect = vinyl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) / window.innerWidth;
      const dy = (e.clientY - cy) / window.innerHeight;
      vinyl.style.transform = `rotateY(${dx * 16}deg) rotateX(${-dy * 16}deg)`;
    }
  });

  // Mobile nav toggle
  const toggle = document.getElementById('nav-toggle');
  const navLinks = document.getElementById('nav-links');
  if (toggle && navLinks) {
    toggle.addEventListener('click', () => {
      const isOpen = navLinks.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(isOpen));
    });
    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        navLinks.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Highlight active nav link while scrolling
  const sections = document.querySelectorAll('main section[id]');
  const navAnchors = document.querySelectorAll('.nav-links a[href^="#"]');
  if (sections.length && navAnchors.length && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('id');
            navAnchors.forEach((a) => {
              a.classList.toggle('active', a.getAttribute('href') === `#${id}`);
            });
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );
    sections.forEach((sec) => observer.observe(sec));
  }
}

/* --------------------------------------------------------------------------
   2. Helpers: Safe Fetch, Artwork Fallback, Song Card Renderer
   -------------------------------------------------------------------------- */
async function apiGet(path) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `Request failed (${res.status})`);
  }
  return res.json();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getMoodClass(mood) {
  const m = (mood || '').toLowerCase();
  if (m.includes('happy')) return 'mood-happy';
  if (m.includes('sad')) return 'mood-sad';
  return 'mood-neutral';
}

const artCache = new Map();
let scdnBlocked = false;

function createFallbackArtSvg(title) {
  const letter = (title || 'S').trim().charAt(0).toUpperCase().replace(/[^A-Z0-9]/, '♪');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="#7c3aed"/><stop offset="55%" stop-color="#ec4899"/><stop offset="100%" stop-color="#ff8a3d"/>` +
    `</linearGradient></defs>` +
    `<rect width="120" height="120" rx="20" fill="url(#g)"/>` +
    `<text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="800">${letter}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

window.handleArtworkError = function handleArtworkError(img) {
  const trackId = img.getAttribute('data-track-id') || '';
  const title = img.getAttribute('data-track-title') || '';
  const step = Number(img.getAttribute('data-art-step') || '0');

  if (step === 0 && trackId) {
    // Remember that direct Spotify CDN failed so later cards skip straight to /api/artwork
    if (img.src && img.src.includes('i.scdn.co')) {
      scdnBlocked = true;
    }
    const apiUrl = `${API_BASE}/api/artwork?track_id=${encodeURIComponent(trackId)}`;
    artCache.set(trackId, apiUrl);
    img.setAttribute('data-art-step', '1');
    img.src = apiUrl;
    return;
  }

  // Final guaranteed inline SVG cover (never shows broken image icon or alt text)
  const fallback = createFallbackArtSvg(title);
  img.onerror = null;
  img.setAttribute('data-art-step', '2');
  img.src = fallback;
};

function getInitialArtworkSrc(song) {
  const trackId = song.track_id || '';
  if (artCache.has(trackId)) {
    return { src: artCache.get(trackId), step: 1 };
  }
  if (!scdnBlocked && song.artwork_url) {
    return { src: song.artwork_url, step: 0 };
  }
  if (trackId) {
    const apiUrl = `${API_BASE}/api/artwork?track_id=${encodeURIComponent(trackId)}`;
    return { src: apiUrl, step: 1 };
  }
  return { src: createFallbackArtSvg(song.track_name), step: 2 };
}

function renderSongCard(song, options = {}) {
  const { dark = false, showSimilarity = false } = options;
  const { src, step } = getInitialArtworkSrc(song);
  const pop = Math.max(0, Math.min(100, Number(song.popularity || 0)));
  const simScore = song.similarity_score !== undefined && song.similarity_score !== null
    ? Number(song.similarity_score).toFixed(1)
    : null;

  return `
    <article class="song-card ${dark ? 'dark-card' : ''}">
      <div class="song-card-top">
        <img
          class="song-art"
          src="${escapeHtml(src)}"
          alt="${escapeHtml(song.track_name)}"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          data-track-id="${escapeHtml(song.track_id)}"
          data-track-title="${escapeHtml(song.track_name)}"
          data-art-step="${step}"
          onerror="window.handleArtworkError(this)"
        />
        <div class="song-meta">
          <h4 class="song-title" title="${escapeHtml(song.track_name)}">${escapeHtml(song.track_name)}</h4>
          <p class="song-artist" title="${escapeHtml(song.artist_name)}">${escapeHtml(song.artist_name)}</p>
          <div class="song-badges">
            <span class="mini-badge">${escapeHtml(song.language)}</span>
            <span class="mini-badge ${getMoodClass(song.mood)}">${escapeHtml(song.mood)}</span>
            ${simScore !== null && showSimilarity ? `<span class="sim-pill">${simScore}% match</span>` : ''}
          </div>
        </div>
      </div>
      <div class="song-card-bottom">
        <div class="pop-meter" title="Spotify Popularity: ${pop}/100">
          <div class="pop-bar"><div class="pop-fill" style="width:${pop}%"></div></div>
          <span>${pop}</span>
        </div>
        <div class="card-actions">
          ${song.track_url ? `<a class="btn-tiny ghost" href="${escapeHtml(song.track_url)}" target="_blank" rel="noopener noreferrer">Spotify</a>` : ''}
          <button
            type="button"
            class="btn-tiny"
            onclick="selectSongForRecommendation('${escapeHtml(song.track_id)}')"
          >Similar</button>
        </div>
      </div>
    </article>
  `;
}

/* --------------------------------------------------------------------------
   3. Overview & Popular Songs
   -------------------------------------------------------------------------- */
async function loadOverview() {
  try {
    const data = await apiGet('/api/overview');
    state.overview = data;

    const fmt = (n) => Number(n).toLocaleString('en-IN');
    document.getElementById('stat-total-songs').textContent = fmt(data.total_songs);
    document.getElementById('stat-total-artists').textContent = fmt(data.total_artists);
    document.getElementById('stat-total-languages').textContent = data.languages.length;
    document.getElementById('stat-languages-list').textContent = data.languages.join(' • ');
    document.getElementById('stat-total-moods').textContent = `${data.moods.length} / ${data.mood_categories.length}`;

    document.getElementById('hero-stat-songs').textContent = fmt(data.total_songs);
    document.getElementById('hero-stat-artists').textContent = fmt(data.total_artists);
    document.getElementById('hero-stat-langs').textContent = data.languages.length;
    document.getElementById('hero-stat-moods').textContent = data.moods.length;

    await loadPopularSongs('All');
  } catch (err) {
    document.getElementById('popular-songs-grid').innerHTML =
      `<div class="empty-state-box">Unable to load dataset overview: ${escapeHtml(err.message)}</div>`;
  }
}

async function loadPopularSongs(language = 'All') {
  const grid = document.getElementById('popular-songs-grid');
  grid.innerHTML = `<div class="skeleton-loader">Loading popular ${escapeHtml(language)} tracks...</div>`;
  try {
    const query = language && language !== 'All' ? `?language=${encodeURIComponent(language)}&limit=8` : '?limit=8';
    const data = await apiGet(`/api/popular${query}`);
    if (!data.songs.length) {
      grid.innerHTML = `<div class="empty-state-box">No popular tracks found for ${escapeHtml(language)}.</div>`;
      return;
    }
    grid.innerHTML = data.songs.map((s) => renderSongCard(s)).join('');
  } catch (err) {
    grid.innerHTML = `<div class="empty-state-box">Error loading popular songs: ${escapeHtml(err.message)}</div>`;
  }
}

function initPopularPills() {
  const group = document.getElementById('popular-lang-pills');
  group.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    group.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadPopularSongs(btn.dataset.lang);
  });
}

/* --------------------------------------------------------------------------
   4. Language Explorer
   -------------------------------------------------------------------------- */
const LANG_META = {
  Tamil: 'Kollywood & Independent Tamil',
  Hindi: 'Bollywood & Indie Hindi',
  Telugu: 'Tollywood & Telugu Melodies',
  Malayalam: 'Mollywood & Coastal Indie',
};

async function loadLanguagesSection() {
  const grid = document.getElementById('language-selector-grid');
  try {
    const data = await apiGet('/api/languages');
    state.languages = data.languages;
    grid.innerHTML = data.languages
      .map((item, idx) => `
        <button type="button" class="lang-card ${idx === 0 ? 'active' : ''}" data-language="${escapeHtml(item.language)}">
          <span class="lang-script">${escapeHtml(LANG_META[item.language] || 'Regional Catalog')}</span>
          <h3 class="lang-name">${escapeHtml(item.language)}</h3>
          <div class="lang-stats-row">
            <span>${Number(item.count).toLocaleString('en-IN')} songs</span>
            <span>Avg Pop: ${item.avg_popularity}</span>
          </div>
        </button>
      `)
      .join('');

    if (data.languages.length) {
      state.activeLanguage = data.languages[0].language;
      await fetchLanguageSongs(true);
    }

    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.lang-card');
      if (!card) return;
      grid.querySelectorAll('.lang-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      state.activeLanguage = card.dataset.language;
      fetchLanguageSongs(true);
    });

    document.getElementById('language-sort-select').addEventListener('change', (e) => {
      state.languageSort = e.target.value;
      fetchLanguageSongs(true);
    });

    document.getElementById('language-load-more').addEventListener('click', () => {
      fetchLanguageSongs(false);
    });
  } catch (err) {
    grid.innerHTML = `<div class="empty-state-box">Failed to load languages: ${escapeHtml(err.message)}</div>`;
  }
}

async function fetchLanguageSongs(reset = false) {
  const grid = document.getElementById('language-songs-grid');
  const loadMoreBtn = document.getElementById('language-load-more');
  if (reset) {
    state.languageOffset = 0;
    grid.innerHTML = `<div class="skeleton-loader">Loading ${escapeHtml(state.activeLanguage)} catalog...</div>`;
  }

  try {
    const limit = 12;
    const url = `/api/songs/by-language?language=${encodeURIComponent(state.activeLanguage)}&sort_by=${encodeURIComponent(state.languageSort)}&limit=${limit}&offset=${state.languageOffset}`;
    const data = await apiGet(url);

    document.getElementById('language-results-title').textContent = `${state.activeLanguage} Collection`;
    document.getElementById('language-results-meta').textContent =
      `Showing ${Math.min(state.languageOffset + data.songs.length, data.total).toLocaleString('en-IN')} of ${data.total.toLocaleString('en-IN')} tracks`;

    const html = data.songs.map((s) => renderSongCard(s)).join('');
    if (reset) {
      grid.innerHTML = html || `<div class="empty-state-box">No songs found.</div>`;
    } else {
      grid.insertAdjacentHTML('beforeend', html);
    }

    state.languageOffset += data.songs.length;
    loadMoreBtn.hidden = state.languageOffset >= data.total;
  } catch (err) {
    grid.innerHTML = `<div class="empty-state-box">Error: ${escapeHtml(err.message)}</div>`;
  }
}

/* --------------------------------------------------------------------------
   5. Mood Explorer
   -------------------------------------------------------------------------- */
const MOOD_DETAILS = {
  Happy: { desc: 'High valence (≥ 0.65) — joyful, celebratory & upbeat', color: '#ff8a3d' },
  Neutral: { desc: 'Balanced valence (0.40–0.65) — groovy, chill & narrative', color: '#c084fc' },
  Sad: { desc: 'Low valence (< 0.40) — soulful, melancholic & emotive', color: '#ff5e6c' },
  'Happy & Energetic': { desc: 'High valence + high energy — dancefloor & festival anthems', color: '#ff8a3d' },
  'Happy & Calm': { desc: 'High valence + gentle energy — warm acoustic & breezy', color: '#ffb86c' },
  'Sad & Energetic': { desc: 'Intense drive + minor/emotive tone — dramatic & cinematic', color: '#ff5e6c' },
  'Sad & Calm': { desc: 'Low energy + introspective tone — late-night acoustic ballads', color: '#a855f7' },
};

async function loadMoodsSection() {
  try {
    const data = await apiGet('/api/moods');
    state.moods.mood = data.moods;
    state.moods.mood_category = data.mood_categories;

    renderMoodOrbs();
    await fetchMoodSongs(true);

    document.querySelector('.mood-type-switch').addEventListener('click', (e) => {
      const tab = e.target.closest('.switch-tab');
      if (!tab) return;
      document.querySelectorAll('.switch-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      state.activeMoodType = tab.dataset.moodType;
      const list = state.moods[state.activeMoodType];
      if (list.length) state.activeMoodValue = list[0].label;
      renderMoodOrbs();
      fetchMoodSongs(true);
    });

    document.getElementById('mood-lang-filter').addEventListener('change', (e) => {
      state.moodLangFilter = e.target.value;
      fetchMoodSongs(true);
    });

    document.getElementById('mood-load-more').addEventListener('click', () => {
      fetchMoodSongs(false);
    });
  } catch (err) {
    document.getElementById('mood-orbs-grid').innerHTML =
      `<div class="empty-state-box">Error loading moods: ${escapeHtml(err.message)}</div>`;
  }
}

function renderMoodOrbs() {
  const grid = document.getElementById('mood-orbs-grid');
  const items = state.moods[state.activeMoodType] || [];
  grid.innerHTML = items
    .map((item) => {
      const meta = MOOD_DETAILS[item.label] || { desc: 'Audio-feature mood cluster', color: '#c084fc' };
      const isActive = item.label === state.activeMoodValue;
      return `
        <button
          type="button"
          class="mood-orb-card ${isActive ? 'active' : ''}"
          style="--orb-color:${meta.color}"
          data-mood-value="${escapeHtml(item.label)}"
        >
          <h4>${escapeHtml(item.label)}</h4>
          <p>${escapeHtml(meta.desc)}</p>
          <span class="mood-orb-count">${Number(item.count).toLocaleString('en-IN')} tracks</span>
        </button>
      `;
    })
    .join('');

  grid.querySelectorAll('.mood-orb-card').forEach((card) => {
    card.addEventListener('click', () => {
      grid.querySelectorAll('.mood-orb-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      state.activeMoodValue = card.dataset.moodValue;
      fetchMoodSongs(true);
    });
  });
}

async function fetchMoodSongs(reset = false) {
  const grid = document.getElementById('mood-songs-grid');
  const loadMoreBtn = document.getElementById('mood-load-more');
  if (reset) {
    state.moodOffset = 0;
    grid.innerHTML = `<div class="skeleton-loader">Tuning ${escapeHtml(state.activeMoodValue)} frequency...</div>`;
  }
  try {
    const limit = 8;
    const params = new URLSearchParams({
      mood_type: state.activeMoodType,
      mood: state.activeMoodValue,
      limit: String(limit),
      offset: String(state.moodOffset),
    });
    if (state.moodLangFilter) params.set('language', state.moodLangFilter);

    const data = await apiGet(`/api/songs/by-mood?${params.toString()}`);
    document.getElementById('mood-results-title').textContent = `${state.activeMoodValue} Frequency`;
    document.getElementById('mood-results-meta').textContent =
      `${data.total.toLocaleString('en-IN')} matching tracks${state.moodLangFilter ? ` in ${state.moodLangFilter}` : ''}`;

    const html = data.songs.map((s) => renderSongCard(s, { dark: true })).join('');
    if (reset) {
      grid.innerHTML = html || `<div class="empty-state-box">No tracks found for this mood + language filter.</div>`;
    } else {
      grid.insertAdjacentHTML('beforeend', html);
    }
    state.moodOffset += data.songs.length;
    loadMoreBtn.hidden = state.moodOffset >= data.total;
  } catch (err) {
    grid.innerHTML = `<div class="empty-state-box">Error: ${escapeHtml(err.message)}</div>`;
  }
}

/* --------------------------------------------------------------------------
   6. Music Analytics (Chart.js)
   -------------------------------------------------------------------------- */
async function loadAnalyticsCharts() {
  try {
    const data = await apiGet('/api/analytics');

    Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
    Chart.defaults.color = '#53426f';

    const palette = ['#7c3aed', '#ff5e6c', '#ff8a3d', '#c084fc'];

    const afLangs = data.audio_features_by_language.map((d) => d.language);
    new Chart(document.getElementById('chart-audio-features'), {
      type: 'bar',
      data: {
        labels: afLangs,
        datasets: [
          { label: 'Energy', data: data.audio_features_by_language.map((d) => d.energy), backgroundColor: '#7c3aed', borderRadius: 8 },
          { label: 'Danceability', data: data.audio_features_by_language.map((d) => d.danceability), backgroundColor: '#ff5e6c', borderRadius: 8 },
          { label: 'Acousticness', data: data.audio_features_by_language.map((d) => d.acousticness), backgroundColor: '#ff8a3d', borderRadius: 8 },
          { label: 'Valence', data: data.audio_features_by_language.map((d) => d.valence), backgroundColor: '#c084fc', borderRadius: 8 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, max: 1, grid: { color: 'rgba(124,58,237,0.08)' } } },
        plugins: { legend: { position: 'top' } },
      },
    });

    new Chart(document.getElementById('chart-languages'), {
      type: 'doughnut',
      data: {
        labels: data.language_distribution.map((d) => d.language),
        datasets: [{
          data: data.language_distribution.map((d) => d.count),
          backgroundColor: palette,
          borderWidth: 0,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: { legend: { position: 'bottom' } },
      },
    });

    new Chart(document.getElementById('chart-moods'), {
      type: 'bar',
      data: {
        labels: data.mood_distribution.map((d) => d.label),
        datasets: [{
          label: 'Songs',
          data: data.mood_distribution.map((d) => d.count),
          backgroundColor: ['#ff8a3d', '#c084fc', '#ff5e6c'],
          borderRadius: 10,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, grid: { color: 'rgba(124,58,237,0.08)' } } },
      },
    });

    new Chart(document.getElementById('chart-avg-popularity'), {
      type: 'bar',
      data: {
        labels: data.language_distribution.map((d) => d.language),
        datasets: [{
          label: 'Average Popularity',
          data: data.language_distribution.map((d) => d.avg_popularity),
          backgroundColor: ['#6d28d9', '#9333ea', '#ff5e6c', '#ff8a3d'],
          borderRadius: 10,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true, max: 100, grid: { color: 'rgba(124,58,237,0.08)' } } },
      },
    });

    new Chart(document.getElementById('chart-pop-hist'), {
      type: 'line',
      data: {
        labels: data.popularity_histogram.map((d) => d.bucket),
        datasets: [{
          label: 'Track Count',
          data: data.popularity_histogram.map((d) => d.count),
          borderColor: '#7c3aed',
          backgroundColor: 'rgba(192, 132, 252, 0.28)',
          fill: true,
          tension: 0.35,
          pointBackgroundColor: '#ff5e6c',
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, grid: { color: 'rgba(124,58,237,0.08)' } } },
      },
    });
  } catch (err) {
    console.error('Analytics load error:', err);
  }
}

/* --------------------------------------------------------------------------
   7. Song Discovery & Search
   -------------------------------------------------------------------------- */
function initSearchSection() {
  const form = document.getElementById('search-form');
  const input = document.getElementById('search-query');
  const langSelect = document.getElementById('search-lang-filter');
  const modePills = document.getElementById('search-mode-pills');

  let debounceTimer = null;

  const runSearch = async () => {
    const q = input.value.trim();
    const lang = langSelect.value;
    const grid = document.getElementById('search-results-grid');
    const statusLabel = document.getElementById('search-count-label');

    grid.innerHTML = `<div class="skeleton-loader">Searching catalog...</div>`;
    try {
      const params = new URLSearchParams({
        q,
        search_by: state.searchMode,
        limit: '16',
      });
      if (lang) params.set('language', lang);

      const data = await apiGet(`/api/search?${params.toString()}`);
      if (q) {
        statusLabel.textContent = `Found ${data.total.toLocaleString('en-IN')} matching track${data.total === 1 ? '' : 's'} for "${q}"`;
      } else {
        statusLabel.textContent = `Showing top tracks${lang ? ` in ${lang}` : ''} — type to search all 18,952 songs`;
      }

      if (!data.songs.length) {
        grid.innerHTML = `
          <div class="empty-state-box">
            <h4>No matching songs found</h4>
            <p>Try another song title, artist name, or clear the language filter.</p>
          </div>
        `;
        return;
      }

      grid.innerHTML = data.songs.map((s) => renderSongCard(s)).join('');
    } catch (err) {
      grid.innerHTML = `<div class="empty-state-box">Search error: ${escapeHtml(err.message)}</div>`;
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch();
  });

  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSearch, 280);
  });

  langSelect.addEventListener('change', runSearch);

  modePills.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    modePills.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.searchMode = btn.dataset.searchBy;
    runSearch();
  });

  runSearch();
}

/* --------------------------------------------------------------------------
   8. Recommendation Engine Workbench
   -------------------------------------------------------------------------- */
function initRecommender() {
  const input = document.getElementById('rec-song-input');
  const dropdown = document.getElementById('rec-autocomplete-list');
  const hiddenTrackId = document.getElementById('rec-selected-track-id');
  const modeGroup = document.getElementById('rec-mode-group');
  const langSelect = document.getElementById('rec-language-select');
  const moodSelect = document.getElementById('rec-mood-select');
  const submitBtn = document.getElementById('rec-submit-btn');

  let acTimer = null;

  const updateControlStates = () => {
    langSelect.disabled = !(state.recMode === 'language' || state.recMode === 'combined');
    moodSelect.disabled = !(state.recMode === 'mood' || state.recMode === 'combined');
  };

  modeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    modeGroup.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.recMode = btn.dataset.mode;
    updateControlStates();
  });

  input.addEventListener('input', () => {
    hiddenTrackId.value = '';
    clearTimeout(acTimer);
    const q = input.value.trim();
    if (q.length < 2) {
      dropdown.hidden = true;
      return;
    }
    acTimer = setTimeout(async () => {
      try {
        const data = await apiGet(`/api/search?q=${encodeURIComponent(q)}&search_by=title&limit=10`);
        if (!data.songs.length) {
          dropdown.innerHTML = `<div class="autocomplete-item"><small>No matching songs found</small></div>`;
          dropdown.hidden = false;
          return;
        }
        dropdown.innerHTML = data.songs
          .map((s) => `
            <button type="button" class="autocomplete-item" data-track-id="${escapeHtml(s.track_id)}">
              <div>
                <strong>${escapeHtml(s.track_name)}</strong>
                <small>${escapeHtml(s.artist_name)}</small>
              </div>
              <small>${escapeHtml(s.language)} • ${escapeHtml(s.mood)}</small>
            </button>
          `)
          .join('');
        dropdown.hidden = false;
      } catch {
        dropdown.hidden = true;
      }
    }, 220);
  });

  dropdown.addEventListener('click', (e) => {
    const item = e.target.closest('.autocomplete-item[data-track-id]');
    if (!item) return;
    const trackId = item.dataset.trackId;
    dropdown.hidden = true;
    selectSongForRecommendation(trackId, false);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.autocomplete-wrap')) {
      dropdown.hidden = true;
    }
  });

  submitBtn.addEventListener('click', runRecommendations);

  updateControlStates();

  setTimeout(async () => {
    try {
      const pop = await apiGet('/api/popular?limit=1');
      if (pop.songs.length) {
        await selectSongForRecommendation(pop.songs[0].track_id, false);
        await runRecommendations();
      }
    } catch {
      // ignore initial seed error
    }
  }, 400);
}

window.selectSongForRecommendation = async function selectSongForRecommendation(trackId, shouldScroll = true) {
  const input = document.getElementById('rec-song-input');
  const hiddenTrackId = document.getElementById('rec-selected-track-id');
  hiddenTrackId.value = trackId;

  if (shouldScroll) {
    document.getElementById('recommend').scrollIntoView({ behavior: 'smooth' });
  }

  try {
    const song = await apiGet(`/api/song/${encodeURIComponent(trackId)}`);
    state.selectedSeedTrack = song;
    input.value = `${song.track_name} — ${song.artist_name}`;
    renderSeedPreview(song);
    if (shouldScroll) {
      await runRecommendations();
    }
  } catch (err) {
    console.error('Could not load seed song:', err);
  }
};

function renderSeedPreview(song) {
  const card = document.getElementById('seed-preview-card');
  const { src, step } = getInitialArtworkSrc(song);
  const art = document.getElementById('seed-artwork');
  art.setAttribute('data-track-id', song.track_id || '');
  art.setAttribute('data-track-title', song.track_name || '');
  art.setAttribute('data-art-step', String(step));
  art.setAttribute('referrerpolicy', 'no-referrer');
  art.onerror = () => window.handleArtworkError(art);
  art.src = src;

  document.getElementById('seed-title').textContent = song.track_name;
  document.getElementById('seed-artist').textContent = song.artist_name;
  document.getElementById('seed-lang').textContent = song.language;
  document.getElementById('seed-mood').textContent = song.mood;

  const features = [
    { name: 'Energy', val: song.energy },
    { name: 'Danceability', val: song.danceability },
    { name: 'Valence', val: song.valence },
    { name: 'Acousticness', val: song.acousticness },
  ];

  document.getElementById('seed-dna-bars').innerHTML = features
    .map((f) => {
      const pct = Math.round(Math.max(0, Math.min(1, Number(f.val || 0))) * 100);
      return `
        <div class="dna-item">
          <span>${f.name} (${pct}%)</span>
          <div class="dna-track"><div class="dna-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('');

  card.hidden = false;
}

async function runRecommendations() {
  const grid = document.getElementById('rec-results-grid');
  const heading = document.getElementById('rec-results-heading');
  const status = document.getElementById('rec-model-status');
  const trackId = document.getElementById('rec-selected-track-id').value;
  const rawQuery = document.getElementById('rec-song-input').value.trim();

  if (!trackId && !rawQuery) {
    grid.innerHTML = `<div class="empty-state-box">Please select a song from the search dropdown first.</div>`;
    return;
  }

  grid.innerHTML = `<div class="skeleton-loader">Computing cosine similarity across 18,952 tracks...</div>`;
  status.textContent = 'Running KNN...';

  try {
    const params = new URLSearchParams({
      mode: state.recMode,
      limit: '9',
    });
    if (trackId) {
      params.set('track_id', trackId);
    } else {
      params.set('song_name', rawQuery);
    }
    if (state.recMode === 'language' || state.recMode === 'combined') {
      params.set('language', document.getElementById('rec-language-select').value);
    }
    if (state.recMode === 'mood' || state.recMode === 'combined') {
      params.set('mood', document.getElementById('rec-mood-select').value);
    }

    const data = await apiGet(`/api/recommend?${params.toString()}`);

    if (data.seed_track) {
      state.selectedSeedTrack = data.seed_track;
      document.getElementById('rec-selected-track-id').value = data.seed_track.track_id;
      renderSeedPreview(data.seed_track);
    }

    const modeLabels = {
      similar: 'Similar Audio DNA',
      language: `${document.getElementById('rec-language-select').value} Recommendations`,
      mood: `${document.getElementById('rec-mood-select').value} Mood Matches`,
      combined: `${document.getElementById('rec-language-select').value} + ${document.getElementById('rec-mood-select').value}`,
    };
    heading.textContent = modeLabels[state.recMode] || 'Recommended Tracks';
    status.textContent = `${data.recommendations.length} Matches Found`;

    if (!data.recommendations.length) {
      grid.innerHTML = `
        <div class="empty-state-box">
          <h4>No recommendations matched those filters</h4>
          <p>Try switching to Similar Songs or selecting another language/mood combination.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = data.recommendations
      .map((s) => renderSongCard(s, { dark: true, showSimilarity: true }))
      .join('');
  } catch (err) {
    status.textContent = 'Error';
    grid.innerHTML = `<div class="empty-state-box">${escapeHtml(err.message)}</div>`;
  }
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', () => {
  initInteractiveEffects();
  initPopularPills();
  loadOverview();
  loadLanguagesSection();
  loadMoodsSection();
  loadAnalyticsCharts();
  initSearchSection();
  initRecommender();
});
