const UI_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const uiCache = {
  homeVod: null,
  homeVodAt: 0,
  moviesLoaded: false,
  meta: new Map(),      // key -> { data, at }
  episodes: new Map(),  // key -> { data, at }
  posts: new Map(),     // key -> { data, at }
  catalog: new Map(),   // key -> { data, at }
  channelsLoaded: false,
  scrollByTab: {},
};

function clearClientContentCache() {
  uiCache.homeVod = null;
  uiCache.homeVodAt = 0;
  uiCache.moviesLoaded = false;
  uiCache.channelsLoaded = false;
  uiCache.meta.clear();
  uiCache.episodes.clear();
  uiCache.posts.clear();
  uiCache.catalog.clear();
}

function cleanText(str) {
  if (!str) return "";
  return String(str)
    .replace(/â€“/g, "–")
    .replace(/â€”/g, "—")
    .replace(/â€™/g, "’")
    .replace(/â€˜/g, "‘")
    .replace(/â€œ/g, "“")
    .replace(/â€\u009d|â€/g, "”")
    .replace(/â€¦/g, "…")
    .replace(/Â /g, " ")
    .replace(/Â/g, "");
}


const EXT_ICON_PALETTE = [
  ["#26a69a", "#0d3b37"],
  ["#f59e0b", "#451a03"],
  ["#ec4899", "#500724"],
  ["#8b5cf6", "#2e1065"],
  ["#3b82f6", "#172554"],
  ["#10b981", "#064e3b"],
  ["#ef4444", "#450a0a"],
  ["#06b6d4", "#164e63"],
  ["#f97316", "#431407"],
  ["#a855f7", "#3b0764"],
  ["#14b8a6", "#134e4a"],
  ["#eab308", "#422006"],
];

const EXT_ICON_GLYPHS = [
  '<polygon points="9,7 18,12 9,17" fill="currentColor"/>',
  '<rect x="4" y="6" width="16" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 6v12M16 6v12" stroke="currentColor" stroke-width="1.8"/>',
  '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 12h16M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.2 1 5.8L12 16.5 6.8 19.2l1-5.8L3.5 9.2l5.9-.9Z" fill="currentColor"/>',
  '<rect x="3" y="7" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 3l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/>',
  '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z" fill="currentColor"/>',
  '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  '<path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="10,9 16,12 10,15" fill="currentColor"/>',
];

function _hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function renderExtensionIcon(ext, size = "md") {
  const key = String(ext?.value || ext?.display_name || "ext");
  const label = cleanText(ext?.display_name || ext?.value || "EX").trim();
  const h = _hashStr(key.toLowerCase());
  const [fg, bg] = EXT_ICON_PALETTE[h % EXT_ICON_PALETTE.length];
  const glyph = EXT_ICON_GLYPHS[(h >> 4) % EXT_ICON_GLYPHS.length];
  const words = label.replace(/[^a-zA-Z0-9\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  const initials = words.length >= 2
    ? (words[0][0] + words[1][0]).toUpperCase()
    : label.slice(0, 2).toUpperCase();
  const cls = size === "sm" ? "ext-icon-wrap sm" : "ext-icon-wrap";
  const fallbackHtml = size === "sm"
    ? `<svg class="ext-icon-svg" viewBox="0 0 24 24">${glyph}</svg>`
    : `<svg class="ext-icon-svg" viewBox="0 0 24 24">${glyph}</svg><span class="ext-icon-initials">${escapeHtml(initials)}</span>`;
  const iconUrl = (ext?.icon || "").trim();
  return `<span class="${cls}" style="--ext-fg:${fg};--ext-bg:${bg};">
    ${iconUrl ? `<img class="ext-icon-img" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(iconUrl)}" alt="" onerror="this.remove()" />` : ""}
    <span class="ext-icon-fallback">${fallbackHtml}</span>
  </span>`;
}

const ICON_PLAY = '<svg class="svg-icon sm" viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>';
const ICON_STAR = '<svg class="svg-icon sm" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const ICON_DOWNLOAD = '<svg class="svg-icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
const ICON_CHECK = '<svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

const state = {
  settings: {},
  currentTab: "home",
  previousTab: "home",
  currentDetailEpisodes: [],
  homeActiveRowIdx: 0,
  homeRowPages: {},
  currentUser: null,
  pendingVerifyEmail: "",
  adminSubTab: "users",
  autoNext: true,
  hudHideTimer: null,
  extTab: "installed",
  tvGroup: "All",
  movieProviderUrl: "",
  movieScrapers: [],
  selectedScraper: null,
  movieCategories: [],
  selectedCategory: null,
  moviePage: 1,
  currentDetail: null,
  playerStreams: [],
  playerMeta: null,
  hls: null,
  historyTimer: null,
  favoriteUrls: new Set(),
  episodeQueue: [],
  episodeIndex: -1,
  currentStreamUrl: "",
  historyItems: [],
  historyFilter: "all",
  customGroups: [],
  hiddenChannels: [],
  favoritesList: [],
  groupPickerChannel: null,
  subSource: null,
  subOffsetMs: 0,
  subBlobUrl: null,
};

const THEMES = ["amoled", "dark", "light"];

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3200);
}

function getBrowserClientId() {
  try {
    let cid = localStorage.getItem("iptvmine_client_id");
    if (!cid || cid.length < 12) {
      cid = (crypto?.randomUUID ? crypto.randomUUID().replace(/-/g, "") : (Math.random().toString(36).slice(2) + Date.now().toString(36)));
      localStorage.setItem("iptvmine_client_id", cid);
    }
    return cid;
  } catch {
    return "";
  }
}

async function api(path, opts = {}) {
  const resp = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Client-Id": getBrowserClientId(), ...(opts.headers || {}) },
    ...opts,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
  return data;
}

function safeJsonAttr(val) {
  return JSON.stringify(val).replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function proxyUrl(url, headers = null) {
  const hdrPart = headers && Object.keys(headers).length ? `&headers=${encodeURIComponent(JSON.stringify(headers))}` : "";
  return `/api/proxy?url=${encodeURIComponent(url)}${hdrPart}`;
}

function downloadUrl(url, filename = "video", headers = null) {
  const hdrPart = headers && Object.keys(headers).length ? `&headers=${encodeURIComponent(JSON.stringify(headers))}` : "";
  return `/api/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(filename || "video")}${hdrPart}`;
}

// ── Navigation & Theme / TV Mode ────────────────────────────────────────────

const TAB_ROUTES = {
  home: { path: "/", title: "Home — IPTVMine Pro" },
  tv: { path: "/live", title: "Live TV — IPTVMine Pro" },
  movies: { path: "/movies", title: "Movies & Series — IPTVMine Pro" },
  history: { path: "/history", title: "Watch History & Bookmarks — IPTVMine Pro" },
  settings: { path: "/settings", title: "Settings — IPTVMine Pro" },
  detail: { path: "/detail", title: "Details — IPTVMine Pro" },
  login: { path: "/login", title: "Sign In — IPTVMine Pro" },
  register: { path: "/register", title: "Register — IPTVMine Pro" },
  "verify-email": { path: "/verify-email", title: "Verify Email — IPTVMine Pro" },
  admin: { path: "/admin", title: "Admin Dashboard — IPTVMine Pro" },
};

function tabFromPath(pathname) {
  const p = String(pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (p === "/live" || p === "/tv") return "tv";
  if (p === "/movies") return "movies";
  if (p === "/history" || p === "/bookmarks") return "history";
  if (p === "/settings") return "settings";
  if (p === "/detail") return "detail";
  if (p === "/login") return "login";
  if (p === "/register") return "register";
  if (p === "/verify-email") return "verify-email";
  if (p === "/admin") return "admin";
  return "home";
}

function navigate(tab, pushUrl = true) {
  let safeTab = TAB_ROUTES[tab] ? tab : "home";
  if (safeTab === "detail" && !state.currentDetail) {
    try {
      const saved = JSON.parse(sessionStorage.getItem("iptvmine_last_detail") || "null");
      if (saved && saved.link) {
        openMovieDetail(saved, false);
        return;
      }
    } catch {}
    safeTab = "home";
  }
  if (state.currentTab && state.currentTab !== "detail") {
    uiCache.scrollByTab[state.currentTab] = window.scrollY || 0;
    if (safeTab === "detail") state.previousTab = state.currentTab;
  }
  state.currentTab = safeTab;
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${safeTab}`));
  const activeNavTab = safeTab === "detail" ? (state.previousTab || "movies") : safeTab;
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === activeNavTab));

  const routeInfo = TAB_ROUTES[safeTab];
  document.title = routeInfo.title;
  if (pushUrl && window.location.pathname !== routeInfo.path) {
    window.history.pushState({ tab: safeTab }, "", routeInfo.path);
  }

  if (safeTab === "home") loadHome();
  else if (safeTab === "tv") loadChannels();
  else if (safeTab === "movies") loadMoviesTab();
  else if (safeTab === "history") loadHistoryAndBookmarks();
  else if (safeTab === "settings") loadSettingsTab();
  else if (safeTab === "admin") initAdminPage();
  const savedY = uiCache.scrollByTab[safeTab] || 0;
  requestAnimationFrame(() => window.scrollTo(0, savedY));
}

window.addEventListener("popstate", (e) => {
  const tab = e.state?.tab || tabFromPath(window.location.pathname);
  navigate(tab, false);
});

function applyTheme(theme) {
  const t = THEMES.includes(theme) ? theme : "amoled";
  document.documentElement.setAttribute("data-theme", t);
  document.getElementById("themeBtn").textContent = t.toUpperCase();
}

async function cycleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") || "amoled";
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  applyTheme(next);
  await api("/api/settings", { method: "POST", body: JSON.stringify({ theme: next }) }).catch(() => {});
}

async function toggleTvMode() {
  const enabled = !document.body.classList.contains("tv-mode");
  document.body.classList.toggle("tv-mode", enabled);
  document.getElementById("tvModeBtn").textContent = enabled ? "TV: ON" : "TV Mode";
  await api("/api/settings", { method: "POST", body: JSON.stringify({ tv_mode: enabled ? "tv" : "mobile" }) }).catch(() => {});
}

// ── Home Tab ────────────────────────────────────────────────────────────────

async function loadHome(force = false) {
  const videosEl = document.getElementById("homeMyVideos");
  const vodEl = document.getElementById("homeVodRows");
  const liveEl = document.getElementById("homeLiveChannels");

  if (force || !uiCache.homeVod || (Date.now() - uiCache.homeVodAt >= UI_CACHE_TTL_MS)) {
    vodEl.innerHTML = `<div class="skeleton-row">${'<div class="skeleton-card"></div>'.repeat(6)}</div>`;
  }

  // 0. Dashboard stats, Continue Watching, and Favorite Channels
  try {
    const [stats, histData, favData] = await Promise.all([api("/api/stats"), api("/api/history"), api("/api/favorites")]);
    state.favoriteUrls = new Set((favData.favorites || []).map((f) => f.url));
    document.getElementById("homeStats").innerHTML = `
      <div class="stat-card"><div class="stat-value">${stats.providers}</div><div class="stat-label">Active Providers</div></div>
      <div class="stat-card"><div class="stat-value">${stats.favorites}</div><div class="stat-label">Favorite Channels</div></div>
      <div class="stat-card"><div class="stat-value">${stats.history}</div><div class="stat-label">Watched Titles</div></div>
      <div class="stat-card"><div class="stat-value">${stats.bookmarks}</div><div class="stat-label">Bookmarks</div></div>`;

    const cwEl = document.getElementById("homeContinueWatching");
    const cwItems = (histData.history || []).slice(0, 6);
    cwEl.innerHTML = cwItems.length
      ? `<h2 class="sub-heading">Continue Watching</h2><div class="history-grid">${cwItems.map(renderHistoryCard).join("")}</div>`
      : "";

    const favEl = document.getElementById("homeFavorites");
    const favs = favData.favorites || [];
    favEl.innerHTML = favs.length
      ? `<h2 class="sub-heading">Favorite Channels (${favs.length})</h2><div class="channel-grid">${favs.map(renderChannelCard).join("")}</div>`
      : "";
  } catch {}

  // 1. Direct videos
  try {
    const { providers } = await api("/api/providers?type=VIDEO");
    const active = providers.filter((p) => p.is_active);
    if (active.length) {
      videosEl.innerHTML = `<h2 class="sub-heading">My Videos</h2><div class="stack-list">${active
        .map(
          (v) => `<div class="list-row" tabindex="0" onclick='openPlayer(${JSON.stringify(v.name)}, "", [{link:${JSON.stringify(v.url)}, server:"Direct", headers:{}}])'>
            <div class="row-info"><div class="row-title">${escapeHtml(v.name)}</div><div class="row-sub">${escapeHtml(v.url)}</div></div>
            <button class="primary-btn">Play</button>
          </div>`
        )
        .join("")}</div>`;
    } else {
      videosEl.innerHTML = "";
    }
  } catch {}

  // 2. VOD rows (instant cache hit unless force=true)
  try {
    let data = !force && uiCache.homeVod && (Date.now() - uiCache.homeVodAt < UI_CACHE_TTL_MS)
      ? uiCache.homeVod
      : null;
    if (!data) {
      data = await api("/api/movies/home");
      if (data && data.rows && data.rows.length) {
        uiCache.homeVod = data;
        uiCache.homeVodAt = Date.now();
      }
    }
    if (data.rows && data.rows.length) {
      if (state.homeActiveRowIdx >= data.rows.length) state.homeActiveRowIdx = 0;
      renderHomeVodGrid(data);
    } else {
      vodEl.innerHTML = `<div class="empty-state">${escapeHtml(data.error || "No movies available. Add a Vega provider and install extensions in Settings.")}</div>`;
    }
  } catch (err) {
    vodEl.innerHTML = `<div class="empty-state">Could not load movies: ${escapeHtml(err.message)}</div>`;
  }

  // 3. Live TV preview
  try {
    const chData = await api(`/api/channels${force ? "?refresh=1" : ""}`);
    if (chData.channels && chData.channels.length) {
      liveEl.innerHTML = `<h2 class="sub-heading">Live TV Channels (${chData.total})</h2>
        <div class="channel-grid">${chData.channels.slice(0, 12).map(renderChannelCard).join("")}</div>`;
    } else {
      liveEl.innerHTML = "";
    }
  } catch {
    liveEl.innerHTML = "";
  }
}


function selectHomeVodRow(idx) {
  state.homeActiveRowIdx = idx;
  if (uiCache.homeVod) renderHomeVodGrid(uiCache.homeVod);
}

function renderHomeVodGrid(data) {
  const vodEl = document.getElementById("homeVodRows");
  if (!vodEl || !data || !data.rows || !data.rows.length) return;
  const activeIdx = Math.min(state.homeActiveRowIdx || 0, data.rows.length - 1);
  const row = data.rows[activeIdx];
  const tabsHtml = data.rows
    .map((r, i) => `<button class="chip ${i === activeIdx ? "active" : ""}" onclick="selectHomeVodRow(${i})">${escapeHtml(r.title)}</button>`)
    .join("");
  vodEl.innerHTML = `
    <div class="home-vod-header">
      <div class="chip-row" style="margin-bottom:0;padding-bottom:4px;">${tabsHtml}</div>
      ${data.scraper?.display_name ? `<span class="badge">${escapeHtml(data.scraper.display_name)}</span>` : ""}
    </div>
    <div class="poster-grid poster-grid-portal">
      ${(row.items || []).map((m) => renderPosterCard(m, data.provider_url, data.scraper?.value || "")).join("")}
    </div>
    <div class="center-bar">
      <button class="ghost-btn" id="homeLoadMoreBtn" onclick="loadMoreHomeVod()">Load More</button>
    </div>`;
}

async function loadMoreHomeVod() {
  const data = uiCache.homeVod;
  if (!data || !data.rows || !data.rows.length) return;
  const activeIdx = Math.min(state.homeActiveRowIdx || 0, data.rows.length - 1);
  const row = data.rows[activeIdx];
  const nextPage = (state.homeRowPages[activeIdx] || 1) + 1;
  const btn = document.getElementById("homeLoadMoreBtn");
  if (btn) { btn.disabled = true; btn.textContent = "Loading..."; }
  try {
    const params = new URLSearchParams({
      provider_url: data.provider_url,
      scraper: data.scraper?.value || "",
      filter: row.filter || "",
      page: String(nextPage),
    });
    const res = await api(`/api/movies/posts?${params.toString()}`);
    const newItems = res.items || [];
    if (newItems.length) {
      const existing = new Set((row.items || []).map((x) => x.link));
      newItems.forEach((it) => { if (!existing.has(it.link)) row.items.push(it); });
      state.homeRowPages[activeIdx] = nextPage;
      renderHomeVodGrid(data);
    } else {
      showToast("No more titles in this category");
      if (btn) { btn.disabled = false; btn.textContent = "Load More"; }
    }
  } catch (err) {
    showToast(`Failed to load more: ${err.message}`);
    if (btn) { btn.disabled = false; btn.textContent = "Load More"; }
  }
}

function renderPosterCard(m, providerUrl, scraperValue) {
  const payload = JSON.stringify({
    title: m.title || "Untitled",
    image: m.image || "",
    link: m.link || "",
    providerUrl,
    scraperValue,
  });
  return `<div class="poster-card" tabindex="0" onclick='openMovieDetail(${payload.replace(/'/g, "&#39;")})'>
    <div class="poster-media">
      <img class="poster-img" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(m.image || "")}" alt="${escapeHtml(cleanText(m.title))}" onerror="this.style.opacity=0.2" />
      <div class="poster-hover-play" aria-hidden="true">${ICON_PLAY}</div>
    </div>
    <div class="poster-title" title="${escapeHtml(cleanText(m.title))}">${escapeHtml(cleanText(m.title))}</div>
  </div>`;
}

function renderChannelCard(c, favIdx = -1) {
  const isFav = state.favoriteUrls.has(c.url);
  const reorderBtns = favIdx >= 0
    ? `<button class="ch-mini-btn" title="Move Up" onclick="event.stopPropagation(); moveFavorite(${favIdx}, -1)">&#9650;</button>
       <button class="ch-mini-btn" title="Move Down" onclick="event.stopPropagation(); moveFavorite(${favIdx}, 1)">&#9660;</button>`
    : "";
  return `<div class="channel-card" tabindex="0" onclick='openPlayer(${safeJsonAttr(c.name)}, ${safeJsonAttr(c.group)}, ${safeJsonAttr([{link: c.url, server: c.source || "Live TV", headers: c.headers || {}}])}, "live")'>
    <img class="channel-logo" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(c.logo || "")}" alt="" onerror="this.style.visibility='hidden'" />
    <div class="channel-meta">
      <div class="channel-name">${escapeHtml(cleanText(c.name))}</div>
      <div class="channel-group">${escapeHtml(cleanText(c.group))}</div>
    </div>
    <div class="channel-actions">
      ${reorderBtns}
      <button class="ch-mini-btn ${isFav ? "active" : ""}" title="Favorite channel" onclick='event.stopPropagation(); toggleFavoriteChannel(${safeJsonAttr(c)}, this)'>${ICON_STAR}</button>
      <button class="ch-mini-btn" title="Add to Custom Group" onclick='event.stopPropagation(); openGroupPicker(${safeJsonAttr(c)})'>+Grp</button>
      <button class="ch-mini-btn" title="Hide channel" onclick='event.stopPropagation(); hideChannel(${safeJsonAttr(c.url)}, ${safeJsonAttr(c.name)})'>Hide</button>
    </div>
  </div>`;
}

async function toggleFavoriteChannel(ch, btn) {
  try {
    const res = await api("/api/favorites", { method: "POST", body: JSON.stringify(ch) });
    if (res.favorited) state.favoriteUrls.add(ch.url);
    else state.favoriteUrls.delete(ch.url);
    if (btn) btn.classList.toggle("active", Boolean(res.favorited));
    showToast(res.favorited ? "Added to Favorites" : "Removed from Favorites");
  } catch (err) {
    showToast(err.message);
  }
}

// ── Live TV Tab ─────────────────────────────────────────────────────────────

let tvSearchTimer = null;
function debouncedLoadChannels() {
  clearTimeout(tvSearchTimer);
  tvSearchTimer = setTimeout(() => loadChannels(false), 260);
}

async function loadChannels(force = false) {
  const grid = document.getElementById("tvChannelGrid");
  const chips = document.getElementById("tvGroupChips");
  const q = document.getElementById("tvSearchInput").value.trim();
  grid.innerHTML = `<div class="empty-state">Loading channels...</div>`;

  try {
    const [cgRes, hidRes, favRes] = await Promise.all([
      api("/api/custom-groups"),
      api("/api/channels/hidden"),
      api("/api/favorites"),
    ]);
    state.customGroups = cgRes.groups || [];
    state.hiddenChannels = hidRes.hidden || [];
    state.favoritesList = favRes.favorites || [];
    state.favoriteUrls = new Set(state.favoritesList.map((f) => f.url));

    const hidBtn = document.getElementById("hiddenChannelsBtn");
    if (hidBtn) hidBtn.textContent = `Hidden (${state.hiddenChannels.length})`;

    const isCustom = state.tvGroup.startsWith("custom:");
    const isFavTab = state.tvGroup === "__favorites__";

    const params = new URLSearchParams();
    if (force) params.set("refresh", "1");
    if (state.tvGroup && state.tvGroup !== "All" && !isCustom && !isFavTab) params.set("group", state.tvGroup);
    if (q) params.set("q", q);
    const data = await api(`/api/channels?${params.toString()}`);

    const chipParts = [
      `<button class="chip ${state.tvGroup === "All" ? "active" : ""}" onclick='selectTvGroup("All")'>All</button>`,
      `<button class="chip custom-chip ${isFavTab ? "active" : ""}" onclick='selectTvGroup("__favorites__")'>Favorites (${state.favoritesList.length})</button>`,
    ];
    state.customGroups.forEach((cg) => {
      const key = `custom:${cg.id}`;
      chipParts.push(`<button class="chip custom-chip ${state.tvGroup === key ? "active" : ""}" onclick='selectTvGroup(${safeJsonAttr(key)})'>${escapeHtml(cg.name)} (${(cg.channels || []).length})</button>`);
    });
    (data.groups || []).forEach((g) => {
      chipParts.push(`<button class="chip ${g === state.tvGroup ? "active" : ""}" onclick='selectTvGroup(${safeJsonAttr(g)})'>${escapeHtml(g)}</button>`);
    });
    chips.innerHTML = chipParts.join("");

    let displayChannels = data.channels || [];
    if (isFavTab) {
      displayChannels = state.favoritesList.filter((c) => !q || cleanText(c.name).toLowerCase().includes(q.toLowerCase()));
      grid.innerHTML = displayChannels.length
        ? displayChannels.map((c, idx) => renderChannelCard(c, idx)).join("")
        : `<div class="empty-state">No favorite channels yet. Click the star on any channel to pin it here and reorder.</div>`;
    } else if (isCustom) {
      const gid = Number(state.tvGroup.split(":")[1]);
      const grp = state.customGroups.find((g) => g.id === gid);
      const list = (grp?.channels || []).filter((c) => !q || cleanText(c.name).toLowerCase().includes(q.toLowerCase()));
      grid.innerHTML = list.length
        ? list.map((c) => renderChannelCard(c)).join("")
        : `<div class="empty-state">No channels in "${escapeHtml(grp?.name || "Group")}" yet. Click "+Grp" on any channel to add it here.</div>`;
    } else if (!displayChannels.length) {
      grid.innerHTML = `<div class="empty-state">No Live TV channels found. Add an IPTV M3U playlist in Settings &gt; Manage Providers.</div>`;
    } else {
      grid.innerHTML = displayChannels.map((c) => renderChannelCard(c)).join("");
    }
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Failed to load channels: ${escapeHtml(err.message)}</div>`;
  }
}

function selectTvGroup(group) {
  state.tvGroup = group;
  loadChannels(false);
}

// ── Movies & Series Tab ─────────────────────────────────────────────────────

async function loadMoviesTab(force = false) {
  const scraperChips = document.getElementById("movieScraperChips");
  const grid = document.getElementById("movieGrid");
  if (!force && uiCache.moviesLoaded && grid.children.length > 0 && state.selectedScraper) {
    return;
  }
  try {
    const extData = await api("/api/extensions");
    state.movieProviderUrl = extData.provider_url || "";
    const installed = (extData.extensions || []).filter((e) => e.installed);
    state.movieScrapers = installed;

    if (!state.movieProviderUrl) {
      scraperChips.innerHTML = "";
      grid.innerHTML = `<div class="empty-state">Add a Vega Movies provider in Settings to browse movies and series.</div>`;
      return;
    }
    if (!installed.length) {
      scraperChips.innerHTML = "";
      grid.innerHTML = `<div class="empty-state">No extensions installed. Go to Settings &gt; Extensions Manager to install scrapers.</div>`;
      return;
    }

    if (!state.selectedScraper || !installed.some((s) => s.value === state.selectedScraper.value)) {
      state.selectedScraper = installed[0];
    }

    scraperChips.innerHTML = installed
      .map(
        (s) => `<button class="chip ${s.value === state.selectedScraper.value ? "active" : ""}" onclick='selectMovieScraper(${JSON.stringify(s.value)})'>${renderExtensionIcon(s, "sm")}<span>${escapeHtml(s.display_name)}</span></button>`
      )
      .join("");

    await loadMovieCatalogAndPosts();
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Error: ${escapeHtml(err.message)}</div>`;
  }
}

function selectMovieScraper(val) {
  state.selectedScraper = state.movieScrapers.find((s) => s.value === val) || state.movieScrapers[0];
  state.selectedCategory = null;
  state.moviePage = 1;
  loadMoviesTab(true);
}

async function loadMovieCatalogAndPosts() {
  const catChips = document.getElementById("movieCategoryChips");
  const grid = document.getElementById("movieGrid");
  grid.innerHTML = `<div class="empty-state">Loading catalog...</div>`;
  try {
    const params = new URLSearchParams({
      provider_url: state.movieProviderUrl,
      scraper: state.selectedScraper.value,
    });
    const catKey = `${state.movieProviderUrl}::${state.selectedScraper.value}`;
    const catHit = uiCache.catalog.get(catKey);
    const catData = (catHit && Date.now() - catHit.at < UI_CACHE_TTL_MS)
      ? catHit.data
      : await api(`/api/movies/catalog?${params.toString()}`).then((d) => {
          if (d?.catalog?.length) uiCache.catalog.set(catKey, { data: d, at: Date.now() });
          return d;
        });
    state.movieCategories = catData.catalog || [];
    if (!state.selectedCategory && state.movieCategories.length) {
      state.selectedCategory = state.movieCategories[0];
    }
    catChips.innerHTML = state.movieCategories
      .map(
        (c, i) => `<button class="chip ${state.selectedCategory && c.filter === state.selectedCategory.filter ? "active" : ""}" onclick="selectMovieCategory(${i})">${escapeHtml(c.title)}</button>`
      )
      .join("");
    await fetchMoviePosts(1, false);
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Catalog error: ${escapeHtml(err.message)}</div>`;
  }
}

function selectMovieCategory(idx) {
  state.selectedCategory = state.movieCategories[idx];
  state.moviePage = 1;
  loadMovieCatalogAndPosts();
}

async function fetchMoviePosts(page = 1, append = false) {
  const grid = document.getElementById("movieGrid");
  const moreBar = document.getElementById("movieLoadMoreBar");
  if (!append) grid.innerHTML = `<div class="empty-state">Loading titles...</div>`;

  try {
    const params = new URLSearchParams({
      provider_url: state.movieProviderUrl,
      scraper: state.selectedScraper.value,
      filter: state.selectedCategory?.filter || "",
      page: String(page),
    });
    const postKey = `${state.movieProviderUrl}::${state.selectedScraper.value}::${state.selectedCategory?.filter || ""}::${page}`;
    const postHit = uiCache.posts.get(postKey);
    const data = (postHit && Date.now() - postHit.at < UI_CACHE_TTL_MS)
      ? postHit.data
      : await api(`/api/movies/posts?${params.toString()}`).then((d) => {
          if (d?.items?.length) uiCache.posts.set(postKey, { data: d, at: Date.now() });
          return d;
        });
    uiCache.moviesLoaded = true;
    const html = (data.items || [])
      .map((m) => renderPosterCard(m, state.movieProviderUrl, state.selectedScraper.value))
      .join("");
    if (append) grid.insertAdjacentHTML("beforeend", html);
    else grid.innerHTML = html || `<div class="empty-state">No titles found in this category.</div>`;
    state.moviePage = page;
    moreBar.style.display = (data.items || []).length >= 10 ? "block" : "none";
  } catch (err) {
    if (!append) grid.innerHTML = `<div class="empty-state">Failed to load movies: ${escapeHtml(err.message)}</div>`;
  }
}

function loadMoreMovies() {
  fetchMoviePosts(state.moviePage + 1, true);
}

async function searchMovies() {
  const q = document.getElementById("movieSearchInput").value.trim();
  if (!q) return fetchMoviePosts(1, false);
  if (!state.selectedScraper) return showToast("Install an extension first");
  const grid = document.getElementById("movieGrid");
  grid.innerHTML = `<div class="empty-state">Searching "${escapeHtml(q)}"...</div>`;
  try {
    const params = new URLSearchParams({
      provider_url: state.movieProviderUrl,
      scraper: state.selectedScraper.value,
      q,
    });
    const data = await api(`/api/movies/search?${params.toString()}`);
    grid.innerHTML =
      (data.items || []).map((m) => renderPosterCard(m, state.movieProviderUrl, state.selectedScraper.value)).join("") ||
      `<div class="empty-state">No results for "${escapeHtml(q)}".</div>`;
    document.getElementById("movieLoadMoreBar").style.display = "none";
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Search error: ${escapeHtml(err.message)}</div>`;
  }
}

// ── Dedicated Movie / Series Detail Page & Download System ──────────────────

let _detailReqSeq = 0;

function _cleanCardTitle(raw) {
  return cleanText(raw || "")
    .replace(/\b(DS4K|WEB-DL|WEBRip|HDRip|HQ-HDTC|HDTC|BluRay|1080p|720p|480p|2160p|4K|Dual Audio|Hindi|Tamil|Telugu|Marathi|English|\[.*?\]|\|.*$).*$/i, "")
    .replace(/[\s•–—-]+$/, "")
    .trim() || cleanText(raw || "");
}

async function openMovieDetail(item, forceRefresh = false) {
  const detailSeq = ++_detailReqSeq;
  state.currentDetail = { ...item, meta: null };
  try {
    sessionStorage.setItem("iptvmine_last_detail", JSON.stringify({
      title: item.title || "",
      image: item.image || "",
      link: item.link || "",
      providerUrl: item.providerUrl || "",
      scraperValue: item.scraperValue || "",
    }));
  } catch {}
  state.currentDetailEpisodes = [];
  closeDownloadBox();
  navigate("detail", true);
  window.scrollTo(0, 0);

  document.getElementById("detailTitle").textContent = cleanText(item.title || "Loading...");
  document.title = `${cleanText(item.title || "Details")} — IPTVMine Pro`;
  const posterEl = document.getElementById("detailPoster");
  if (item.image) { posterEl.style.display = "block"; posterEl.src = item.image; }
  else { posterEl.style.display = "none"; posterEl.removeAttribute("src"); }
  document.getElementById("detailSynopsis").innerHTML = `
    <span class="skel skel-line"></span>
    <span class="skel skel-line"></span>
    <span class="skel skel-line short"></span>`;
  document.getElementById("detailBadges").innerHTML = `
    <span class="skel skel-pill"></span>
    <span class="skel skel-pill" style="width:64px;"></span>
    <span class="skel skel-pill" style="width:74px;"></span>`;
  const genresEl = document.getElementById("detailGenres");
  if (genresEl) genresEl.innerHTML = `<span class="skel skel-pill" style="width:68px;"></span><span class="skel skel-pill" style="width:76px;"></span>`;
  const castEl = document.getElementById("detailCast");
  if (castEl) { castEl.style.display = "none"; castEl.textContent = ""; }
  const creatorsEl = document.getElementById("detailCreators");
  if (creatorsEl) { creatorsEl.style.display = "none"; creatorsEl.textContent = ""; }
  const galWrap = document.getElementById("detailGalleryWrap");
  const galGrid = document.getElementById("detailGalleryGrid");
  if (galWrap && galGrid) {
    galWrap.style.display = "block";
    galGrid.innerHTML = `<span class="skel skel-thumb"></span><span class="skel skel-thumb"></span><span class="skel skel-thumb"></span><span class="skel skel-thumb"></span>`;
  }
  const trWrap = document.getElementById("detailTrailerWrap");
  if (trWrap) trWrap.style.display = "none";
  const trPlayer = document.getElementById("detailTrailerPlayer");
  if (trPlayer) trPlayer.innerHTML = "";
  document.getElementById("detailServers").innerHTML = `
    <span class="skel skel-row"></span>
    <span class="skel skel-row"></span>
    <span class="skel skel-row"></span>`;
  document.getElementById("detailEpisodesWrap").style.display = "none";
  const epFilterEl = document.getElementById("detailEpisodeFilter");
  if (epFilterEl) epFilterEl.value = "";
  syncDetailBookmarkButton(item.link);

  try {
    const params = new URLSearchParams({
      provider_url: item.providerUrl,
      scraper: item.scraperValue,
      link: item.link,
      title: cleanText(item.title || ""),
    });
    if (forceRefresh) params.set("refresh", "1");
    const metaKey = `${item.providerUrl}::${item.scraperValue}::${item.link}`;
    const metaHit = !forceRefresh ? uiCache.meta.get(metaKey) : null;
    const { meta } = (metaHit && Date.now() - metaHit.at < UI_CACHE_TTL_MS)
      ? { meta: metaHit.data }
      : await api(`/api/movies/meta?${params.toString()}`).then((d) => {
          if (d?.meta && (d.meta.title || (d.meta.linkList && d.meta.linkList.length))) {
            uiCache.meta.set(metaKey, { data: d.meta, at: Date.now() });
          }
          return d;
        });
    if (detailSeq !== _detailReqSeq) return;
    state.currentDetail.meta = meta || {};
    const cardClean = _cleanCardTitle(item.title || "");
    const metaClean = cleanText(meta.title || "").trim();
    const titlesDiffer = Boolean(cardClean && metaClean && !cardClean.toLowerCase().includes(metaClean.toLowerCase()) && !metaClean.toLowerCase().includes(cardClean.toLowerCase()));
    const displayTitle = titlesDiffer ? cardClean : (metaClean || cardClean || "Untitled");
    document.getElementById("detailTitle").textContent = displayTitle;
    document.title = `${displayTitle} — IPTVMine Pro`;
    // Keep the clicked card's poster so the image doesn't suddenly swap to an old IMDb working-title poster
    const finalPoster = item.image || meta.image || "";
    state.currentDetail.displayTitle = displayTitle;
    state.currentDetail.displayPoster = finalPoster;
    if (finalPoster) { posterEl.style.display = "block"; posterEl.src = finalPoster; }
    document.getElementById("detailSynopsis").textContent = cleanText(meta.synopsis || "No synopsis available.");
    const heroImg = meta.background || meta.image || item.image || "";
    const heroEl = document.getElementById("detailHero");
    if (heroImg) {
      heroEl.style.backgroundImage = `linear-gradient(180deg, rgba(12, 16, 22, 0.72), var(--surface)), url("${heroImg.replace(/"/g, "")}")`;
    } else {
      heroEl.style.backgroundImage = "";
    }

    const linkList = meta.linkList || [];
    const imdbBadge = meta.imdbRating
      ? `<span class="badge imdb-badge">${ICON_STAR}<span>IMDb ${escapeHtml(meta.imdbRating)} / 10</span></span>`
      : "";
    const akaBadge = titlesDiffer ? `<span class="badge">IMDb Title: ${escapeHtml(metaClean)}</span>` : "";
    document.getElementById("detailBadges").innerHTML = [
      imdbBadge,
      akaBadge,
      meta.year ? `<span class="badge">${escapeHtml(meta.year)}</span>` : "",
      meta.runtime ? `<span class="badge">${escapeHtml(meta.runtime)}</span>` : "",
      meta.type ? `<span class="badge">${escapeHtml(meta.type.toUpperCase())}</span>` : "",
      meta.imdbId ? `<span class="badge">${escapeHtml(meta.imdbId)}</span>` : "",
      item.scraperValue ? `<span class="badge">${escapeHtml(item.scraperValue)}</span>` : "",
      linkList.length ? `<span class="badge">${linkList.length} ${linkList.length === 1 ? "Source" : "Sources"}</span>` : "",
    ].join("");
    if (genresEl) {
      genresEl.innerHTML = (meta.genres || [])
        .map((g) => `<span class="genre-pill">${escapeHtml(g)}</span>`)
        .join("");
    }
    if (castEl && meta.cast && meta.cast.length) {
      castEl.textContent = `Stars: ${meta.cast.join(", ")}`;
      castEl.style.display = "block";
    }
    if (creatorsEl && meta.director && meta.director.length) {
      creatorsEl.textContent = `Creators / Director: ${meta.director.join(", ")}`;
      creatorsEl.style.display = "block";
    }
    renderDetailGallery(meta.screenshots || []);
    renderDetailTrailer(meta.trailerId || "", displayTitle, meta.year || "");

    const srvEl = document.getElementById("detailServers");
    if (!linkList.length) {
      srvEl.innerHTML = `<div class="empty-state">No servers listed for this title.</div>`;
    } else {
      const isSeries =
        String(meta.type || "").toLowerCase() === "series" ||
        linkList.some((s) => Boolean(s.episodesLink && String(s.episodesLink).trim())) ||
        linkList.some((s) => (s.directLinks || []).length > 1) ||
        linkList.some((s) => (s.directLinks || []).some((d) => /\b(ep(isode)?\s*\d+|s\d+e\d+)\b/i.test(d.title || "")));

      if (isSeries) {
        srvEl.innerHTML = `
          <div class="form-group" style="margin-bottom:0;">
            <label for="detailSeasonSelect">Select Season / Quality</label>
            <select id="detailSeasonSelect" class="text-input" onchange="renderSelectedSeason(Number(this.value))">
              ${linkList
                .map((srv, idx) => `<option value="${idx}">${escapeHtml(cleanText(srv.title || `Season ${idx + 1}`))}${srv.quality ? ` (${escapeHtml(srv.quality)})` : ""}</option>`)
                .join("")}
            </select>
          </div>`;
        renderSelectedSeason(0);
      } else {
        document.getElementById("detailEpisodesWrap").style.display = "none";
        srvEl.innerHTML = linkList
          .map((srv, idx) => {
            const dLinks = (srv.directLinks || []).filter((d) => d && d.link);
            if (dLinks.length > 1) {
              return dLinks
                .map((dl, di) => {
                  const rowTitle = cleanText(dl.title || srv.title || `Source ${di + 1}`);
                  const fullName = `${displayTitle} - ${rowTitle}`;
                  return `<div class="list-row">
                    <div class="row-info">
                      <div class="row-title">${escapeHtml(rowTitle)}</div>
                      <div class="row-sub">${escapeHtml(cleanText(srv.title || ""))} ${escapeHtml(srv.quality || "")}</div>
                    </div>
                    <div class="row-actions">
                      <button class="ghost-btn" onclick='resolveForDownload(${safeJsonAttr(dl.link)}, ${safeJsonAttr(fullName)}, ${safeJsonAttr(dl.type || meta.type || "movie")})'>${ICON_DOWNLOAD}<span>Download</span></button>
                      <button class="primary-btn" onclick='resolveDirectLink(${safeJsonAttr(dl.link)}, ${safeJsonAttr(fullName)}, ${safeJsonAttr(dl.type || meta.type || "movie")})'>${ICON_PLAY}<span>Play</span></button>
                    </div>
                  </div>`;
                })
                .join("");
            }
            const hasDirect = dLinks.length > 0;
            const hasEps = Boolean(srv.episodesLink && String(srv.episodesLink).trim());
            const fullName = `${displayTitle} ${srv.quality || ""}`.trim();
            return `<div class="list-row">
              <div class="row-info">
                <div class="row-title">${escapeHtml(cleanText(srv.title || `Server ${idx + 1}`))}</div>
                <div class="row-sub">${escapeHtml(srv.quality || "")}</div>
              </div>
              <div class="row-actions">
                ${hasDirect ? `<button class="ghost-btn" onclick='resolveForDownload(${safeJsonAttr(dLinks[0].link)}, ${safeJsonAttr(fullName)}, ${safeJsonAttr(dLinks[0].type || meta.type || "movie")})'>${ICON_DOWNLOAD}<span>Download</span></button>` : ""}
                ${hasDirect ? `<button class="primary-btn" onclick="resolveAndPlayServer(${idx})">${ICON_PLAY}<span>Play</span></button>` : ""}
                ${hasEps ? `<button class="ghost-btn" onclick="loadServerEpisodes(${idx})">Episodes</button>` : ""}
              </div>
            </div>`;
          })
          .join("");
      }
    }
  } catch (err) {
    document.getElementById("detailSynopsis").textContent = `Error loading metadata: ${err.message}`;
    document.getElementById("detailServers").innerHTML = "";
  }
}

function goBackFromDetail() {
  navigate(state.previousTab || "home", true);
}

function closeDetailModal() {
  if (state.currentTab === "detail") goBackFromDetail();
}

function refreshCurrentDetail() {
  if (!state.currentDetail) return;
  openMovieDetail(state.currentDetail, true);
}

function closeDownloadBox() {
  const box = document.getElementById("detailDownloadBox");
  if (box) box.style.display = "none";
}
function renderDetailGallery(shots) {
  const wrap = document.getElementById("detailGalleryWrap");
  const grid = document.getElementById("detailGalleryGrid");
  if (!wrap || !grid) return;
  const cleanShots = (shots || []).filter((u) => typeof u === "string" && u.startsWith("http"));
  if (!cleanShots.length) {
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";
  grid.innerHTML = cleanShots
    .map((u) => `<div class="gallery-thumb" tabindex="0" onclick='openLightbox(${safeJsonAttr(u)})'>
      <img loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(u)}" alt="Still" onerror="this.parentElement.remove()" />
    </div>`)
    .join("");
}

let _trailerReqSeq = 0;
function _mountYoutubeEmbed(player, ytLink, vid, title) {
  if (ytLink) ytLink.href = `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`;
  player.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?rel=0&modestbranding=1" title="${escapeHtml(title)} Official Trailer" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
}

async function renderDetailTrailer(trailerId, title, year = "") {
  const wrap = document.getElementById("detailTrailerWrap");
  const player = document.getElementById("detailTrailerPlayer");
  const ytLink = document.getElementById("detailTrailerYoutubeLink");
  if (!wrap || !player) return;
  const cleanTitle = cleanText(title || "").replace(/\b(1080p|720p|480p|4k|web-dl|hdrip|hindi|dual audio).*$/i, "").trim();
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanTitle + " official trailer")}`;
  if (trailerId) {
    wrap.style.display = "block";
    _mountYoutubeEmbed(player, ytLink, trailerId, cleanTitle || "Official");
    return;
  }
  if (!cleanTitle) {
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";
  if (ytLink) ytLink.href = searchUrl;
  player.innerHTML = `<div class="trailer-fallback"><div class="spinner" style="width:26px;height:26px;border-width:3px;"></div><p class="muted" style="margin:10px 0 0;">Finding official YouTube trailer...</p></div>`;
  const seq = ++_trailerReqSeq;
  try {
    const res = await api(`/api/movies/trailer?title=${encodeURIComponent(cleanTitle)}&year=${encodeURIComponent(year || "")}`);
    if (seq !== _trailerReqSeq) return;
    if (res && res.trailerId) {
      if (state.currentDetail?.meta) {
        state.currentDetail.meta.trailerId = res.trailerId;
        const shots = Array.isArray(state.currentDetail.meta.screenshots) ? [...state.currentDetail.meta.screenshots] : [];
        if (shots.length < 4) {
          ["hqdefault.jpg", "1.jpg", "2.jpg", "3.jpg"].forEach((f) => {
            const u = `https://i.ytimg.com/vi/${encodeURIComponent(res.trailerId)}/${f}`;
            if (!shots.includes(u)) shots.push(u);
          });
          state.currentDetail.meta.screenshots = shots.slice(0, 8);
          renderDetailGallery(state.currentDetail.meta.screenshots);
        }
      }
      _mountYoutubeEmbed(player, ytLink, res.trailerId, cleanTitle);
    } else {
      player.innerHTML = `<div class="trailer-fallback">
        <p class="muted" style="margin:0 0 10px;">Trailer could not be auto-embedded for this title.</p>
        <a class="primary-btn" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Watch Trailer on YouTube</a>
      </div>`;
    }
  } catch {
    if (seq !== _trailerReqSeq) return;
    player.innerHTML = `<div class="trailer-fallback">
      <p class="muted" style="margin:0 0 10px;">Trailer could not be auto-embedded right now.</p>
      <a class="primary-btn" href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Watch Trailer on YouTube</a>
    </div>`;
  }
}

function scrollToTrailer() {
  const wrap = document.getElementById("detailTrailerWrap");
  if (wrap && wrap.style.display !== "none") {
    wrap.scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    const t = cleanText(state.currentDetail?.meta?.title || state.currentDetail?.title || "");
    window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(t + " official trailer")}`, "_blank", "noopener");
  }
}

function openLightbox(url) {
  const modal = document.getElementById("lightboxModal");
  const img = document.getElementById("lightboxImg");
  if (!modal || !img) return;
  img.src = url;
  modal.style.display = "flex";
}

function closeLightbox() {
  const modal = document.getElementById("lightboxModal");
  if (modal) modal.style.display = "none";
}


function _extractEpisodeNum(title, fallbackIdx) {
  const m = String(title || "").match(/(?:episode|ep\.?|e)\s*0*(\d+)/i);
  return m ? Number(m[1]) : fallbackIdx + 1;
}

function _formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return "";
  if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} GB`;
  return `${Math.round(b / 1048576)} MB`;
}

function _cleanEpisodeDisplayTitle(rawTitle, epNum, officialTitle) {
  let base = cleanText(rawTitle || `Episode ${epNum}`).trim();
  // Strip noisy .mkv/.mp4 filenames if present
  const seM = base.match(/S0*(\d+)[ ._-]*E0*(\d+)/i);
  if (/\.(mkv|mp4|avi|webm)/i.test(base)) {
    base = seM ? `Episode ${Number(seM[2])} • S${String(Number(seM[1])).padStart(2, "0")}E${String(Number(seM[2])).padStart(2, "0")}` : `Episode ${epNum}`;
  }
  const off = cleanText(officialTitle || "").trim();
  const isGenericOfficial = !off || /^episode\s*\d+$/i.test(off);
  if (!isGenericOfficial && !base.toLowerCase().includes(off.toLowerCase())) {
    return `${base} — ${off}`;
  }
  return base;
}

function renderEpisodeRows(episodes, seasonLabel = "") {
  const meta = state.currentDetail?.meta || {};
  const epMetaMap = meta.episodeMeta || {};
  const fallbackShots = (meta.screenshots || []).filter((u) => typeof u === "string" && u.startsWith("http"));
  const fallbackBackdrop = meta.background || meta.image || state.currentDetail?.image || "";
  const sMatch = String(seasonLabel || "").match(/season\s*0*(\d+)|s0*(\d+)/i);
  const seasonNum = sMatch ? Number(sMatch[1] || sMatch[2]) : null;
  const showTitle = state.currentDetail?.displayTitle || cleanText(meta.title || state.currentDetail?.title || "");

  const normalized = episodes.map((ep, i) => {
    const rawTitle = cleanText(ep.title || `Episode ${i + 1}`);
    const epNum = _extractEpisodeNum(rawTitle, i);
    const official = (seasonNum && epMetaMap[`s${seasonNum}e${epNum}`]) || epMetaMap[`e${epNum}`] || null;
    const displayTitle = _cleanEpisodeDisplayTitle(rawTitle, epNum, official?.title || "");
    const thumb = official?.thumbnail || (fallbackShots.length ? fallbackShots[i % fallbackShots.length] : fallbackBackdrop);
    const sizeText = _formatBytes(ep.size);
    const subParts = [cleanText(seasonLabel || "").replace(/\s*\(\d+\s*episodes\)/i, "").trim(), sizeText].filter(Boolean);
    return {
      epNum,
      epBadge: `E${String(epNum).padStart(2, "0")}`,
      title: displayTitle,
      overview: official?.overview || "",
      thumbnail: thumb || fallbackBackdrop || "",
      fallbackThumb: fallbackBackdrop || "",
      link: ep.link,
      type: ep.type || "series",
      sub: subParts.join(" • "),
      fullTitle: `${showTitle} - ${displayTitle}`,
    };
  });

  normalized.sort((a, b) => a.epNum - b.epNum);
  state.currentDetailEpisodes = normalized.map((ep, idx) => ({ ...ep, idx }));
  state.episodeQueue = state.currentDetailEpisodes.map((ep) => ({
    link: ep.link,
    title: ep.fullTitle,
    type: ep.type,
  }));
  const countEl = document.getElementById("detailEpisodeCount");
  if (countEl) countEl.textContent = String(state.currentDetailEpisodes.length);
  filterDetailEpisodes();
}

function fallbackEpisodeThumb(img) {
  const fb = img.dataset.fallback || "";
  if (fb && img.src !== fb) {
    img.dataset.fallback = "";
    img.src = fb;
  } else {
    img.remove();
  }
}

function filterDetailEpisodes() {
  const list = document.getElementById("detailEpisodes");
  const q = (document.getElementById("detailEpisodeFilter")?.value || "").trim().toLowerCase();
  const rows = (state.currentDetailEpisodes || []).filter((ep) => !q || ep.title.toLowerCase().includes(q) || (ep.overview || "").toLowerCase().includes(q));
  if (!rows.length) {
    list.innerHTML = `<div class="empty-state">No matching episodes found.</div>`;
    return;
  }
  list.innerHTML = rows
    .map((ep) => `<div class="list-row episode-row">
      <div class="episode-row-left">
        <div class="episode-thumb-box" onclick='state.episodeIndex=${ep.idx}; resolveDirectLink(${safeJsonAttr(ep.link)}, ${safeJsonAttr(ep.fullTitle)}, ${safeJsonAttr(ep.type)})'>
          ${ep.thumbnail ? `<img class="episode-thumb-img" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(ep.thumbnail)}" data-fallback="${escapeHtml(ep.fallbackThumb || "")}" alt="" onerror="fallbackEpisodeThumb(this)" />` : ""}
          <span class="episode-thumb-badge">${escapeHtml(ep.epBadge)}</span>
          <span class="episode-thumb-play" aria-hidden="true">${ICON_PLAY}</span>
        </div>
        <div class="row-info episode-info">
          <div class="row-title">${escapeHtml(ep.title)}</div>
          ${ep.overview ? `<div class="row-sub episode-overview">${escapeHtml(ep.overview)}</div>` : ""}
          ${ep.sub ? `<div class="row-sub episode-meta-line">${escapeHtml(ep.sub)}</div>` : ""}
        </div>
      </div>
      <div class="row-actions episode-actions">
        <button class="ghost-btn" onclick='resolveForDownload(${safeJsonAttr(ep.link)}, ${safeJsonAttr(ep.fullTitle)}, ${safeJsonAttr(ep.type)})'>${ICON_DOWNLOAD}<span>Download</span></button>
        <button class="primary-btn" onclick='state.episodeIndex=${ep.idx}; resolveDirectLink(${safeJsonAttr(ep.link)}, ${safeJsonAttr(ep.fullTitle)}, ${safeJsonAttr(ep.type)})'>${ICON_PLAY}<span>Play</span></button>
      </div>
    </div>`)
    .join("");
}

async function _tryAutoExpandPackLink(packLink, seasonLabel) {
  const packKey = `zippack::${state.currentDetail?.providerUrl || ""}::${state.currentDetail?.scraperValue || ""}::${packLink}`;
  const hit = uiCache.episodes.get(packKey);
  if (hit && Date.now() - hit.at < UI_CACHE_TTL_MS && Array.isArray(hit.data) && hit.data.length > 1) {
    renderEpisodeRows(hit.data, seasonLabel);
    return true;
  }
  try {
    const res = await api("/api/movies/resolve-stream", {
      method: "POST",
      body: JSON.stringify({
        provider_url: state.currentDetail.providerUrl,
        scraper: state.currentDetail.scraperValue,
        link: packLink,
        type: "series",
        meta: state.currentDetail.meta,
      }),
    });
    const streams = res?.streams || [];
    const zipSrv = streams.find(_isZipStream);
    if (!zipSrv) return false;

    const zRes = await api("/api/zip/inspect", {
      method: "POST",
      body: JSON.stringify({ url: zipSrv.link, headers: zipSrv.headers || {} }),
    });
    const entries = zRes?.entries || [];
    if (entries.length > 1) {
      const epList = entries.map((e) => ({
        title: e.title,
        link: e.stream_url,
        downloadUrl: e.download_url,
        type: "series",
        isDirectProxy: true,
      }));
      uiCache.episodes.set(packKey, { data: epList, at: Date.now() });
      renderEpisodeRows(epList, `${seasonLabel || "Season Pack"} (${entries.length} episodes)`);
      return true;
    }
  } catch {}
  return false;
}

async function renderSelectedSeason(serverIdx) {
  const meta = state.currentDetail?.meta;
  const srv = meta?.linkList?.[serverIdx];
  const wrap = document.getElementById("detailEpisodesWrap");
  const list = document.getElementById("detailEpisodes");
  if (!srv) {
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";

  const dLinks = (srv.directLinks || []).filter((d) => d && d.link);
  const epLink = (srv.episodesLink || "").trim();

  // Case 1: Already has multiple individual episode links
  if (dLinks.length > 1) {
    renderEpisodeRows(dLinks, srv.title || "");
    return;
  }

  // Case 2: Has episodesLink -> fetch from extension; if <= 1 returned, auto-expand ZIP pack
  if (epLink) {
    await loadServerEpisodes(serverIdx, dLinks);
    if (state.currentDetailEpisodes.length === 1 && state.currentDetailEpisodes[0]?.link) {
      const singleLink = state.currentDetailEpisodes[0].link;
      list.innerHTML = `<span class="skel skel-row"></span><span class="skel skel-row"></span><span class="skel skel-row"></span>`;
      const expanded = await _tryAutoExpandPackLink(singleLink, srv.title || "");
      if (!expanded) renderEpisodeRows(state.currentDetailEpisodes, srv.title || "");
    }
    return;
  }

  // Case 3: Single directLink (very often a .zip season pack!) -> auto-expand all episodes immediately!
  if (dLinks.length === 1) {
    list.innerHTML = `<span class="skel skel-row"></span><span class="skel skel-row"></span><span class="skel skel-row"></span>`;
    const expanded = await _tryAutoExpandPackLink(dLinks[0].link, srv.title || "");
    if (!expanded) {
      renderEpisodeRows(dLinks, srv.title || "");
    }
    return;
  }

  state.currentDetailEpisodes = [];
  list.innerHTML = `<div class="empty-state">No episodes found for this season.</div>`;
}

async function loadServerEpisodes(serverIdx, fallbackDirectLinks = []) {
  const srv = state.currentDetail?.meta?.linkList?.[serverIdx];
  if (!srv || !srv.episodesLink) return;
  const wrap = document.getElementById("detailEpisodesWrap");
  const list = document.getElementById("detailEpisodes");
  wrap.style.display = "block";
  list.innerHTML = `<div class="empty-state">Loading episodes...</div>`;
  try {
    const params = new URLSearchParams({
      provider_url: state.currentDetail.providerUrl,
      scraper: state.currentDetail.scraperValue,
      url: srv.episodesLink,
    });
    const epKey = `${state.currentDetail.providerUrl}::${state.currentDetail.scraperValue}::${srv.episodesLink}`;
    const epHit = uiCache.episodes.get(epKey);
    const { episodes } = (epHit && Date.now() - epHit.at < UI_CACHE_TTL_MS)
      ? { episodes: epHit.data }
      : await api(`/api/movies/episodes?${params.toString()}`).then((d) => {
          if (d?.episodes?.length) uiCache.episodes.set(epKey, { data: d.episodes, at: Date.now() });
          return d;
        });
    const realEps = (episodes || [])
      .filter((ep) => ep && (ep.link || (ep.directLinks && ep.directLinks[0]?.link)))
      .map((ep, i) => ({
        title: ep.title || `Episode ${i + 1}`,
        link: ep.link || ep.directLinks?.[0]?.link || "",
        type: "series",
      }));
    if (realEps.length) {
      renderEpisodeRows(realEps, srv.title || "");
    } else if (fallbackDirectLinks && fallbackDirectLinks.length) {
      renderEpisodeRows(fallbackDirectLinks, srv.title || "");
    } else {
      state.currentDetailEpisodes = [];
      list.innerHTML = `<div class="empty-state">No episodes found for this season.</div>`;
    }
  } catch (err) {
    if (fallbackDirectLinks && fallbackDirectLinks.length) {
      renderEpisodeRows(fallbackDirectLinks, srv.title || "");
    } else {
      list.innerHTML = `<div class="empty-state">Failed: ${escapeHtml(err.message)}</div>`;
    }
  }
}

function _getPrimaryDetailTarget() {
  if (state.currentDetailEpisodes && state.currentDetailEpisodes.length) {
    const first = state.currentDetailEpisodes[0];
    return { link: first.link, title: first.fullTitle, type: first.type || "series", isEpisode: true };
  }
  const meta = state.currentDetail?.meta;
  const firstSrv = (meta?.linkList || []).find((s) => (s.directLinks || []).some((d) => d && d.link));
  const dl = firstSrv?.directLinks?.find((d) => d && d.link);
  if (dl) {
    return {
      link: dl.link,
      title: state.currentDetail?.displayTitle || cleanText(meta?.title || state.currentDetail?.title || "Video"),
      type: dl.type || meta?.type || "movie",
      isEpisode: false,
    };
  }
  return null;
}

function quickPlayCurrentDetail() {
  const target = _getPrimaryDetailTarget();
  if (!target) return showToast("No playable source ready yet");
  if (target.isEpisode) state.episodeIndex = 0;
  resolveDirectLink(target.link, target.title, target.type);
}

function quickDownloadCurrentDetail() {
  const target = _getPrimaryDetailTarget();
  if (!target) return showToast("No downloadable source ready yet");
  resolveForDownload(target.link, target.title, target.type);
}

function resolveAndPlayServer(serverIdx) {
  const srv = state.currentDetail?.meta?.linkList?.[serverIdx];
  const dl = srv?.directLinks?.[0];
  if (!dl) return showToast("No direct stream link on this server");
  resolveDirectLink(dl.link, state.currentDetail.displayTitle || state.currentDetail.meta?.title || state.currentDetail.title, dl.type || state.currentDetail.meta?.type || "movie");
}


function _isZipStream(s) {
  if (!s) return false;
  if (s.is_zip_pack) return true;
  const u = decodeURIComponent(String(s.link || "")).toLowerCase();
  return u.includes(".zip") || /\bpack\b/i.test(String(s.server || ""));
}

async function expandZipPackIntoDetail(zipStream, showTitle) {
  const overlay = document.getElementById("resolvingOverlay");
  const statusEl = document.getElementById("resolvingStatusText");
  if (overlay) overlay.style.display = "flex";
  if (statusEl) statusEl.textContent = "Reading episodes inside season ZIP pack (instant Range scan)...";
  try {
    const res = await api("/api/zip/inspect", {
      method: "POST",
      body: JSON.stringify({ url: zipStream.link, headers: zipStream.headers || {} }),
    });
    const entries = res.entries || [];
    if (!entries.length) {
      showToast(res.error || "No video episodes found inside this ZIP pack.");
      return false;
    }
    const wrap = document.getElementById("detailEpisodesWrap");
    if (wrap) wrap.style.display = "block";
    const epList = entries.map((e) => ({
      title: e.title,
      filename: e.filename || "",
      size: e.size || 0,
      link: e.stream_url,
      downloadUrl: e.download_url,
      type: "series",
      isDirectProxy: true,
    }));
    renderEpisodeRows(epList, `ZIP Season Pack (${entries.length} episodes)`);
    showToast(`Found all ${entries.length} episodes inside the season pack!`);
    wrap?.scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  } catch (err) {
    showToast(`ZIP pack read failed: ${err.message}`);
    return false;
  } finally {
    if (overlay) overlay.style.display = "none";
  }
}

async function resolveDirectLink(link, title, mediaType) {
  const overlay = document.getElementById("resolvingOverlay");
  const statusEl = document.getElementById("resolvingStatusText");
  overlay.style.display = "flex";
  statusEl.textContent = "Probing live servers & filtering dead links...";
  try {
    if (String(link || "").startsWith("/api/zip/stream")) {
      const tcLink = link + (link.includes("?") ? "&" : "?") + "transcode=1";
      openPlayer(title, "ZIP Pack Stream", [
        { server: "Direct Stream", link, headers: {}, alreadyProxied: true },
        { server: "Browser Compatible (MP4)", link: tcLink, headers: {}, alreadyProxied: true },
      ], mediaType, {
        poster: state.currentDetail?.displayPoster || state.currentDetail?.image || state.currentDetail?.meta?.image || "",
        provider_url: state.currentDetail?.providerUrl || "",
        scraper_value: state.currentDetail?.scraperValue || "",
        meta_link: state.currentDetail?.link || "",
      });
      return;
    }
    if (/\.(mp4|m3u8|webm|mkv)(\?|$)/i.test(link || "")) {
      openPlayer(title, "Direct Stream", [{ server: "Direct", link, headers: {} }], mediaType, {
        poster: state.currentDetail?.displayPoster || state.currentDetail?.image || state.currentDetail?.meta?.image || "",
        provider_url: state.currentDetail?.providerUrl || "",
        scraper_value: state.currentDetail?.scraperValue || "",
        meta_link: state.currentDetail?.link || "",
      });
      return;
    }
    const res = await api("/api/movies/resolve-stream", {
      method: "POST",
      body: JSON.stringify({
        provider_url: state.currentDetail.providerUrl,
        scraper: state.currentDetail.scraperValue,
        link,
        type: mediaType,
        meta: state.currentDetail.meta,
      }),
    });
    if (!res.streams || !res.streams.length) {
      showToast(res.error || "No playable streams found");
      return;
    }
    const zipSrv = res.streams.find(_isZipStream);
    const nonZip = res.streams.filter((s) => !_isZipStream(s));
    if (zipSrv && (!nonZip.length || /pack|season/i.test(title || ""))) {
      const expanded = await expandZipPackIntoDetail(zipSrv, title);
      if (expanded) return;
    }
    if (res.is_fallback) showToast(`Auto-switched to ${res.server_title}`);
    openPlayer(title, res.server_title || "", nonZip.length ? nonZip : res.streams, mediaType, {
      poster: state.currentDetail.displayPoster || state.currentDetail.image || state.currentDetail.meta?.image || "",
      provider_url: state.currentDetail.providerUrl,
      scraper_value: state.currentDetail.scraperValue,
      meta_link: state.currentDetail.link,
    });
  } catch (err) {
    showToast(`Stream error: ${err.message}`);
  } finally {
    overlay.style.display = "none";
  }
}

async function resolveForDownload(link, title, mediaType) {
  const overlay = document.getElementById("resolvingOverlay");
  const statusEl = document.getElementById("resolvingStatusText");
  overlay.style.display = "flex";
  statusEl.textContent = "Fetching download mirrors...";
  try {
    let streams = [];
    if (String(link || "").startsWith("/api/zip/stream")) {
      window.location.href = link + (link.includes("?") ? "&" : "?") + "download=1";
      return;
    }
    if (/\.(mp4|m3u8|webm|mkv)(\?|$)/i.test(link || "")) {
      streams = [{ server: "Direct File", link, headers: {} }];
    } else {
      const res = await api("/api/movies/resolve-stream", {
        method: "POST",
        body: JSON.stringify({
          provider_url: state.currentDetail.providerUrl,
          scraper: state.currentDetail.scraperValue,
          link,
          type: mediaType,
          meta: state.currentDetail.meta,
        }),
      });
      streams = res.streams || [];
    }
    if (!streams.length) {
      showToast("No downloadable mirrors found for this source.");
      return;
    }
    const box = document.getElementById("detailDownloadBox");
    const list = document.getElementById("detailDownloadList");
    document.getElementById("detailDownloadTitle").textContent = `Download: ${cleanText(title)}`;
    list.innerHTML = streams
      .map((s, idx) => {
        const isHls = (s.link || "").toLowerCase().includes(".m3u8") || (s.type || "").toLowerCase() === "m3u8";
        const fname = `${cleanText(title)}${s.quality ? " " + s.quality : ""}`.trim();
        const dlHref = downloadUrl(s.link, fname, s.headers || {});
        return `<div class="list-row">
          <div class="row-info">
            <div class="row-title">${escapeHtml(s.server || `Mirror ${idx + 1}`)} ${s.quality ? `<span class="badge">${escapeHtml(s.quality)}</span>` : ""} ${isHls ? `<span class="badge">HLS</span>` : ""}</div>
            <div class="row-sub" style="word-break:break-all;">${escapeHtml((s.link || "").slice(0, 90))}${(s.link || "").length > 90 ? "..." : ""}</div>
          </div>
          <div class="row-actions">
            <button class="ghost-btn" onclick='navigator.clipboard?.writeText(${safeJsonAttr(s.link)}).then(() => showToast("Link copied!"))'>Copy URL</button>
            <a class="primary-btn" style="text-decoration:none;" href="${escapeHtml(dlHref)}" download>${ICON_DOWNLOAD}<span>Download</span></a>
          </div>
        </div>`;
      })
      .join("");
    box.style.display = "block";
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showToast(`Download error: ${err.message}`);
  } finally {
    overlay.style.display = "none";
  }
}

function downloadCurrentStream() {
  if (!state.currentStreamUrl) return showToast("No active stream to download");
  const title = cleanText(state.playerMeta?.title || "video");
  const activeStream = state.playerStreams?.find((s) => s.link === state.currentStreamUrl);
  const href = downloadUrl(state.currentStreamUrl, title, activeStream?.headers || {});
  const a = document.createElement("a");
  a.href = href;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(`Starting download: ${title}`);
}

async function syncDetailBookmarkButton(link) {
  const btn = document.getElementById("detailBookmarkBtn");
  if (!btn || !link) return;
  try {
    const { bookmarks } = await api("/api/bookmarks");
    const isSaved = (bookmarks || []).some((b) => b.item_key === link || b.meta_link === link);
    btn.classList.toggle("active-bookmark", isSaved);
    const sp = btn.querySelector("span");
    if (sp) sp.textContent = isSaved ? "Bookmarked" : "Bookmark";
  } catch {}
}

async function toggleCurrentBookmark() {
  if (!state.currentDetail) return;
  const res = await api("/api/bookmarks", {
    method: "POST",
    body: JSON.stringify({
      item_key: state.currentDetail.link,
      title: state.currentDetail.displayTitle || state.currentDetail.meta?.title || state.currentDetail.title,
      poster: state.currentDetail.displayPoster || state.currentDetail.image || state.currentDetail.meta?.image || "",
      media_type: state.currentDetail.meta?.type || "movie",
      provider_url: state.currentDetail.providerUrl,
      scraper_value: state.currentDetail.scraperValue,
      meta_link: state.currentDetail.link,
    }),
  });
  const btn = document.getElementById("detailBookmarkBtn");
  if (btn) {
    btn.classList.toggle("active-bookmark", Boolean(res.bookmarked));
    const sp = btn.querySelector("span");
    if (sp) sp.textContent = res.bookmarked ? "Bookmarked" : "Bookmark";
  }
  showToast(res.bookmarked ? "Added to Bookmarks" : "Removed from Bookmarks");
}

// ── Full-Screen Video Player (HLS.js + Proxy + Auto-Fallback) ───────────────

function openPlayer(title, subtitle, streams, mediaType = "movie", extraMeta = {}) {
  state.playerStreams = streams || [];
  state.playerMeta = { title, subtitle, mediaType, startSec: Number(extraMeta.startSec || 0), ...extraMeta };
  document.getElementById("playerModal").style.display = "flex";
  document.body.style.overflow = "hidden";
  document.getElementById("playerTitle").textContent = title;
  document.getElementById("playerSubtitle").textContent = subtitle || "";
  document.getElementById("playerError").style.display = "none";

  const sel = document.getElementById("playerServerSelect");
  if (state.playerStreams.length > 1) {
    sel.style.display = "inline-block";
    sel.innerHTML = state.playerStreams
      .map((s, i) => `<option value="${i}">${escapeHtml(s.server || `Server ${i + 1}`)} ${escapeHtml(s.quality || "")}</option>`)
      .join("");
  } else {
    sel.style.display = "none";
  }
  playStreamIndex(0);
}

function playStreamIndex(index) {
  const s = state.playerStreams[index];
  if (!s) return;
  const video = document.getElementById("videoPlayer");
  const errEl = document.getElementById("playerError");
  errEl.style.display = "none";
  state._transcodeStartOffset = 0;
  setCinemaBuffering(true, "Loading stream...");

  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }

  state.currentStreamUrl = s.link;
  const prevBtn = document.getElementById("prevEpBtn");
  const nextBtn = document.getElementById("nextEpBtn");
  const autoBtn = document.getElementById("autoNextToggleBtn");
  const topEpBtn = document.getElementById("topEpisodesBtn");
  const botEpBtn = document.getElementById("bottomEpisodesBtn");
  const hasQueue = state.episodeQueue.length > 1 && state.episodeIndex >= 0;
  if (prevBtn) prevBtn.style.display = hasQueue && state.episodeIndex > 0 ? "inline-flex" : "none";
  if (nextBtn) nextBtn.style.display = hasQueue && state.episodeIndex + 1 < state.episodeQueue.length ? "inline-flex" : "none";
  if (autoBtn) { autoBtn.style.display = hasQueue ? "inline-flex" : "none"; autoBtn.classList.toggle("active", state.autoNext); }
  if (topEpBtn) topEpBtn.style.display = hasQueue ? "inline-flex" : "none";
  if (botEpBtn) botEpBtn.style.display = hasQueue ? "inline-flex" : "none";
  bindCinemaPlayerEvents();
  pokePlayerHud();
  video.onended = () => {
    if (state.autoNext && state.episodeQueue.length > 1 && state.episodeIndex >= 0 && state.episodeIndex + 1 < state.episodeQueue.length) {
      showToast("Playing next episode...");
      playAdjacentEpisode(1);
    }
  };
  clearTimeout(state.playerFallbackTimer);
  video.onerror = null;
  video.onloadedmetadata = null;

  const proxied = (s.alreadyProxied || String(s.link || "").startsWith("/api/")) ? s.link : proxyUrl(s.link, s.headers || {});
  const isHls = s.link.toLowerCase().includes(".m3u8") || (s.type || "").toLowerCase() === "m3u8";
  const serverLabel = s.server || `Server ${index + 1}`;
  let failedOnce = false;

  const handlePlaybackFailure = (reason) => {
    if (failedOnce) return;
    setCinemaBuffering(false);
    failedOnce = true;
    clearTimeout(state.playerFallbackTimer);
    if (index + 1 < state.playerStreams.length) {
      showToast(`${serverLabel} unsupported — switching to next server...`);
      const selEl = document.getElementById("playerServerSelect");
      if (selEl) selEl.value = String(index + 1);
      playStreamIndex(index + 1);
    } else {
      errEl.innerHTML = `
        <span>${escapeHtml(reason || "This stream format (e.g. MKV / HEVC / GDrive download-only) cannot be decoded natively in the browser.")}</span>
        <div class="player-error-actions">
          <button class="ghost-btn" onclick="copyCurrentStreamUrl()">Copy URL (VLC / MPV)</button>
          <a class="primary-btn" href="${escapeHtml(s.link)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Open / Download</a>
        </div>`;
      errEl.style.display = "flex";
    }
  };

  if (isHls && window.Hls && window.Hls.isSupported()) {
    const hls = new window.Hls({ enableWorker: true });
    state.hls = hls;
    const qSel = document.getElementById("playerQualitySelect");
    const aSel = document.getElementById("playerAudioSelect");
    if (qSel) qSel.style.display = "none";
    if (aSel) aSel.style.display = "none";

    hls.loadSource(proxied);
    hls.attachMedia(video);
    hls.on(window.Hls.Events.MANIFEST_PARSED, (_, data) => {
      clearTimeout(state.playerFallbackTimer);
      const levels = hls.levels || data?.levels || [];
      if (qSel && levels.length > 1) {
        qSel.style.display = "inline-block";
        qSel.innerHTML = `<option value="-1">Auto</option>` + levels
          .map((lv, idx) => `<option value="${idx}">${lv.height ? lv.height + "p" : Math.round((lv.bitrate || 0) / 1000) + "k"}</option>`)
          .join("");
        qSel.value = "-1";
      }
      refreshHlsAudioTracks(hls);
    });
    hls.on(window.Hls.Events.AUDIO_TRACKS_UPDATED, () => refreshHlsAudioTracks(hls));
    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (data.fatal) handlePlaybackFailure("HLS stream failed to load on this server.");
    });
  } else {
    video.src = proxied;
    video.onloadedmetadata = () => {
      clearTimeout(state.playerFallbackTimer);
    };
    video.onerror = () => handlePlaybackFailure(
      /download\s*only|gdrive/i.test(serverLabel)
        ? `${serverLabel} is a download-only link and cannot stream directly in the browser.`
        : "This video format or source could not be played in the browser."
    );
    if (index + 1 < state.playerStreams.length) {
      state.playerFallbackTimer = setTimeout(() => {
        if (video.readyState < 1) handlePlaybackFailure("Stream timed out.");
      }, 12000);
    }
  }

  const resumeAt = Number(state.playerMeta?.startSec || 0);
  if (resumeAt > 3) {
    const onMeta = () => {
      if (video.duration && resumeAt < video.duration - 5) video.currentTime = resumeAt;
      video.removeEventListener("loadedmetadata", onMeta);
    };
    video.addEventListener("loadedmetadata", onMeta);
  }
  video.play().catch((err) => {
    if (err && err.name === "NotSupportedError") {
      handlePlaybackFailure("Browser does not support this stream format.");
    }
  });
  clearInterval(state.historyTimer);
  state.historyTimer = setInterval(() => savePlaybackHistory(s.link), 10000);
  savePlaybackHistory(s.link);
}

function switchPlayerStream(val) {
  playStreamIndex(Number(val));
}

function savePlaybackHistory(streamUrl) {
  const video = document.getElementById("videoPlayer");
  if (!state.playerMeta) return;
  api("/api/history", {
    method: "POST",
    body: JSON.stringify({
      item_key: state.playerMeta.meta_link || streamUrl,
      title: state.playerMeta.title,
      subtitle: state.playerMeta.subtitle || "",
      poster: state.playerMeta.poster || "",
      stream_url: streamUrl,
      media_type: state.playerMeta.mediaType || "movie",
      provider_url: state.playerMeta.provider_url || "",
      scraper_value: state.playerMeta.scraper_value || "",
      meta_link: state.playerMeta.meta_link || "",
      position_sec: video.currentTime || 0,
      duration_sec: video.duration || 0,
    }),
  }).catch(() => {});
}

function closePlayer() {
  const video = document.getElementById("videoPlayer");
  clearInterval(state.historyTimer);
  clearTimeout(state.playerFallbackTimer);
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }
  video.pause();
  video.removeAttribute("src");
  video.load();
  clearSubtitles(true);
  document.getElementById("subtitlePanel").style.display = "none";
  const epDr = document.getElementById("playerEpisodesDrawer");
  if (epDr) epDr.style.display = "none";
  clearTimeout(state.hudHideTimer);
  setCinemaBuffering(false);
  document.getElementById("playerModal").style.display = "none";
  document.body.style.overflow = "";
}

// ── History & Bookmarks Tab ─────────────────────────────────────────────────

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(rem).padStart(2, "0")}s`;
  return `${rem}s`;
}

function renderHistoryCard(h) {
  const title = cleanText(h.title || "Untitled");
  const initial = (title.trim()[0] || "M").toUpperCase();
  const pos = Number(h.position_sec || 0);
  const dur = Number(h.duration_sec || 0);
  const pct = dur > 0 ? Math.min(100, Math.round((pos / dur) * 100)) : (pos > 0 ? 12 : 0);
  const timeText = dur > 0 ? `${formatDuration(pos)} / ${formatDuration(dur)} (${pct}%)` : `${formatDuration(pos)} watched`;
  const hasDetail = Boolean(h.meta_link && h.provider_url && h.scraper_value);
  const resumeCall = `openPlayer(${safeJsonAttr(title)}, ${safeJsonAttr(cleanText(h.subtitle || ""))}, ${safeJsonAttr([{link: h.stream_url, server: "Resume", headers: {}}])}, ${safeJsonAttr(h.media_type || "movie")}, ${safeJsonAttr({startSec: pos, poster: h.poster || "", provider_url: h.provider_url || "", scraper_value: h.scraper_value || "", meta_link: h.meta_link || ""})})`;
  const detailCall = hasDetail
    ? `openMovieDetail(${safeJsonAttr({title, image: h.poster || "", link: h.meta_link, providerUrl: h.provider_url, scraperValue: h.scraper_value})})`
    : "";

  return `<div class="history-card" tabindex="0">
    <div class="history-thumb-wrap" onclick='${resumeCall}'>
      <div class="history-thumb-fallback">${escapeHtml(initial)}</div>
      ${h.poster ? `<img class="history-thumb" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(h.poster)}" alt="${escapeHtml(title)}" onerror="this.remove()" />` : ""}
      <div class="history-thumb-progress"><div style="width:${pct}%"></div></div>
    </div>
    <div class="history-body">
      <div>
        <div class="history-top">
          <div class="history-title">${escapeHtml(title)}</div>
          <button class="icon-btn" title="Remove from history" style="padding:4px 6px;" onclick="removeHistoryItem(${h.id})"><svg class="svg-icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        </div>
        <div class="history-meta">
          <span class="badge" style="margin-left:0;">${escapeHtml((h.media_type || "movie").toUpperCase())}</span>
          <span>${escapeHtml(timeText)}</span>
        </div>
      </div>
      <div class="history-actions">
        <button class="primary-btn" onclick='${resumeCall}'>${ICON_PLAY}<span>Resume</span></button>
        ${hasDetail ? `<button class="ghost-btn" onclick='${detailCall}'>Details</button>` : ""}
      </div>
    </div>
  </div>`;
}

function setHistoryFilter(type, btn) {
  state.historyFilter = type;
  document.querySelectorAll("#historyFilterChips .chip").forEach((c) => c.classList.remove("active"));
  if (btn) btn.classList.add("active");
  renderHistoryView();
}

function renderHistoryView() {
  const hEl = document.getElementById("historyList");
  const q = (document.getElementById("historySearchInput")?.value || "").trim().toLowerCase();
  const filtered = (state.historyItems || []).filter((h) => {
    const typeOk = state.historyFilter === "all" || String(h.media_type || "").toLowerCase() === state.historyFilter;
    const qOk = !q || cleanText(h.title || "").toLowerCase().includes(q);
    return typeOk && qOk;
  });
  hEl.innerHTML = filtered.length
    ? filtered.map(renderHistoryCard).join("")
    : `<div class="empty-state">No matching watch history found.</div>`;
}

async function removeHistoryItem(id) {
  await api(`/api/history?id=${id}`, { method: "DELETE" });
  state.historyItems = state.historyItems.filter((h) => h.id !== id);
  renderHistoryView();
  showToast("Removed from history");
}

async function loadHistoryAndBookmarks() {
  const hEl = document.getElementById("historyList");
  const bEl = document.getElementById("bookmarksGrid");
  try {
    const [{ history }, { bookmarks }] = await Promise.all([api("/api/history"), api("/api/bookmarks")]);
    state.historyItems = history || [];
    renderHistoryView();

    bEl.innerHTML = bookmarks.length
      ? bookmarks
          .map((b) =>
            renderPosterCard({ title: b.title, image: b.poster, link: b.meta_link }, b.provider_url, b.scraper_value)
          )
          .join("")
      : `<div class="empty-state">No saved bookmarks yet. Open any movie or series and click Bookmark to save it here.</div>`;
  } catch (err) {
    hEl.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

async function clearAllHistory() {
  await api("/api/history", { method: "DELETE" });
  showToast("Watch history cleared");
  loadHistoryAndBookmarks();
}

// ── Settings Tab (Providers, Extensions, DNS) ───────────────────────────────

async function loadSettingsTab() {
  await Promise.all([loadProviders(), loadExtensions(), loadDnsSettings()]);
  const { settings } = await api("/api/settings");
  state.settings = settings;
  document.getElementById("preferH264Toggle").checked = settings.prefer_h264 !== "false";
}

async function savePlaybackPref() {
  const checked = document.getElementById("preferH264Toggle").checked;
  await api("/api/settings", { method: "POST", body: JSON.stringify({ prefer_h264: String(checked) }) });
  showToast("Playback preference saved");
}

async function loadProviders() {
  const el = document.getElementById("providersList");
  const { providers } = await api("/api/providers");
  if (!providers.length) {
    el.innerHTML = `<div class="empty-state">No providers added yet. Click "+ Add" to add an IPTV M3U or Vega Movies repo.</div>`;
    return;
  }
  el.innerHTML = providers
    .map(
      (p) => `<div class="list-row">
        <div class="row-info">
          <div class="row-title">${escapeHtml(p.name)} <span class="badge">${escapeHtml(p.type)}</span></div>
          <div class="row-sub">${escapeHtml(p.url)}</div>
        </div>
        <div class="row-actions">
          <button class="ghost-btn" onclick="toggleProvider(${p.id}, ${p.is_active ? "false" : "true"})">${p.is_active ? "Disable" : "Enable"}</button>
          <button class="danger-btn" onclick="deleteProvider(${p.id})">Delete</button>
        </div>
      </div>`
    )
    .join("");
}

function openAddProviderModal() {
  document.getElementById("addProviderModal").style.display = "flex";
}
function closeAddProviderModal() {
  document.getElementById("addProviderModal").style.display = "none";
}

async function submitNewProvider() {
  const type = document.getElementById("provType").value;
  const name = document.getElementById("provName").value.trim();
  const url = document.getElementById("provUrl").value.trim();
  const user_agent = document.getElementById("provUa").value.trim();
  const fileInput = document.getElementById("provM3uFile");
  if (fileInput && fileInput.files && fileInput.files.length) {
    const fd = new FormData();
    fd.append("file", fileInput.files[0]);
    if (name) fd.append("name", name);
    try {
      const resp = await fetch("/api/providers/upload-m3u", { method: "POST", credentials: "same-origin", headers: { "X-Client-Id": getBrowserClientId() }, body: fd });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Upload failed");
      fileInput.value = "";
      closeAddProviderModal();
      showToast("M3U file uploaded!");
      if (state.currentTab === "settings") loadSettingsTab();
      else loadHome(true);
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (!url) return showToast("Please enter a Provider URL or choose an M3U file");
  try {
    await api("/api/providers", { method: "POST", body: JSON.stringify({ name, url, type, user_agent }) });
    closeAddProviderModal();
    document.getElementById("provName").value = "";
    document.getElementById("provUrl").value = "";
    clearClientContentCache();
    showToast("Provider saved!");
    if (state.currentTab === "settings") loadSettingsTab();
    else loadHome(true);
  } catch (err) {
    showToast(err.message);
  }
}

async function toggleProvider(id, isActive) {
  await api(`/api/providers/${id}`, { method: "PATCH", body: JSON.stringify({ is_active: isActive }) });
  loadProviders();
}

async function deleteProvider(id) {
  await api(`/api/providers/${id}`, { method: "DELETE" });
  clearClientContentCache();
  showToast("Provider removed");
  loadProviders();
}

function switchExtTab(tab) {
  state.extTab = tab;
  document.getElementById("extTabInstalled").classList.toggle("active", tab === "installed");
  document.getElementById("extTabAvailable").classList.toggle("active", tab === "available");
  loadExtensions(false);
}

async function loadExtensions(force = false) {
  const el = document.getElementById("extensionsList");
  el.innerHTML = `<div class="empty-state">Loading extensions...</div>`;
  try {
    const data = await api(`/api/extensions${force ? "?refresh=1" : ""}`);
    const allExts = data.extensions || [];
    const installedCount = allExts.filter((e) => e.installed).length;
    const availableCount = allExts.filter((e) => !e.disabled).length;
    if (state.extTab === "installed" && installedCount === 0 && availableCount > 0) {
      state.extTab = "available";
      document.getElementById("extTabInstalled").classList.remove("active");
      document.getElementById("extTabAvailable").classList.add("active");
    }
    const list = allExts.filter((e) => (state.extTab === "installed" ? e.installed : !e.disabled));
    document.getElementById("extTabInstalled").textContent = `Installed (${installedCount})`;
    document.getElementById("extTabAvailable").textContent = `Available (${availableCount})`;

    if (!data.provider_url) {
      el.innerHTML = `<div class="empty-state">Add a Vega Movies provider first to browse extensions.</div>`;
      return;
    }
    if (data.error && !allExts.length) {
      el.innerHTML = `<div class="empty-state">Failed to load extensions: ${escapeHtml(data.error)}</div>`;
      return;
    }
    if (!list.length) {
      el.innerHTML = `<div class="empty-state">${state.extTab === "installed" ? "No extensions installed yet. Switch to Available tab." : "No extensions available."}</div>`;
      return;
    }
    el.innerHTML = list
      .map(
        (e) => `<div class="list-row">
          <div class="ext-row-left">
            ${renderExtensionIcon(e, "md")}
            <div class="row-info">
              <div class="row-title">${escapeHtml(e.display_name)} <span class="badge">v${escapeHtml(e.version)} &middot; ${escapeHtml(e.type)}</span></div>
              <div class="row-sub">${escapeHtml(e.value)}</div>
            </div>
          </div>
          <button class="${e.installed ? "danger-btn" : "primary-btn"}" onclick='toggleExtension(${JSON.stringify(e.value)}, ${!e.installed}, ${JSON.stringify(e.display_name)})'>
            ${e.installed ? "Uninstall" : "Install"}
          </button>
        </div>`
      )
      .join("");
  } catch (err) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
  }
}

async function toggleExtension(value, install, displayName) {
  await api("/api/extensions", { method: "POST", body: JSON.stringify({ value, installed: install, display_name: displayName }) });
  clearClientContentCache();
  showToast(install ? `Installed ${displayName}` : `Removed ${displayName}`);
  loadExtensions(false);
}

async function loadDnsSettings() {
  const data = await api("/api/dns");
  const list = document.getElementById("dnsModesList");
  document.getElementById("customDohRow").style.display = data.mode === "custom" ? "flex" : "none";
  document.getElementById("customDohInput").value = data.custom_url || "";

  list.innerHTML = data.modes
    .map(
      (m) => `<div class="list-row ${m.key === data.mode ? "selected" : ""}" tabindex="0" onclick='selectDnsMode(${JSON.stringify(m.key)})'>
        <div class="row-info">
          <div class="row-title">${escapeHtml(cleanText(m.title))} <span class="badge">${escapeHtml(m.badge)}</span></div>
          <div class="row-sub">${escapeHtml(m.subtitle)}</div>
        </div>
        <span>${m.key === data.mode ? "${ICON_CHECK}" : ""}</span>
      </div>`
    )
    .join("");
  testActiveDns();
}

async function selectDnsMode(mode) {
  await api("/api/dns", { method: "POST", body: JSON.stringify({ mode }) });
  loadDnsSettings();
}

async function saveCustomDoh() {
  const custom_url = document.getElementById("customDohInput").value.trim();
  await api("/api/dns", { method: "POST", body: JSON.stringify({ mode: "custom", custom_url }) });
  showToast("Custom DoH URL saved");
  testActiveDns();
}

async function testActiveDns() {
  const el = document.getElementById("dnsStatusText");
  el.textContent = "Testing DNS resolver...";
  try {
    const res = await api("/api/dns/test", { method: "POST", body: JSON.stringify({}) });
    el.textContent = res.success ? `Active Resolver: Resolving in ${res.latency_ms}ms` : res.message || "Resolver unreachable (falling back to System DNS)";
  } catch {
    el.textContent = "DNS test failed";
  }
}

// ── Keyboard & TV Remote Controls ───────────────────────────────────────────

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" || e.key === "Backspace") {
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (document.getElementById("playerModal").style.display !== "none") {
      e.preventDefault();
      closePlayer();
    } else if (state.currentTab === "detail") {
      e.preventDefault();
      closeDetailModal();
    } else if (document.getElementById("addProviderModal").style.display !== "none") {
      e.preventDefault();
      closeAddProviderModal();
    }
  } else if (document.getElementById("playerModal").style.display !== "none") {
    const video = document.getElementById("videoPlayer");
    if (e.key === "ArrowRight") {
      video.currentTime = Math.min((video.duration || 0), video.currentTime + 10);
    } else if (e.key === "ArrowLeft") {
      video.currentTime = Math.max(0, video.currentTime - 10);
    } else if (e.key === " ") {
      e.preventDefault();
      video.paused ? video.play() : video.pause();
    }
  }
});

// ── Bootstrap ───────────────────────────────────────────────────────────────

(async function init() {
  try {
    const { settings } = await api("/api/settings");
    state.settings = settings;
    applyTheme(settings.theme || "amoled");
    if (settings.tv_mode === "tv") {
      document.body.classList.add("tv-mode");
      document.getElementById("tvModeBtn").textContent = "TV: ON";
    }
  } catch {}
  await refreshAuthState();
  const startTab = window.__INITIAL_TAB__ || tabFromPath(window.location.pathname);
  navigate(startTab, false);
})();

// ── Pro Player Controls & Backup / Restore ──────────────────────────────────
function seekPlayer(deltaSec) {
  const v = document.getElementById("videoPlayer");
  if (!v) return;
  const curSrc = v.currentSrc || v.src || "";

  // Handle ffmpeg transcoded pipe streams via server-side ?start= seeking
  if (curSrc.includes("transcode=1")) {
    const baseOffset = Number(state._transcodeStartOffset || 0);
    const targetSec = Math.max(0, Math.floor(baseOffset + (v.currentTime || 0) + deltaSec));
    state._transcodeStartOffset = targetSec;
    const u = new URL(curSrc, window.location.origin);
    u.searchParams.set("start", String(targetSec));
    setCinemaBuffering(true, `Seeking to ${_fmtPlayerClock(targetSec)}...`);
    v.src = u.pathname + u.search;
    v.play().catch(() => {});
    pokePlayerHud();
    return;
  }

  // Live / non-seekable stream guard (prevents browser from restarting at 0:00)
  const hasSeekable = v.seekable && v.seekable.length > 0;
  if (!isFinite(v.duration) && !hasSeekable) {
    showToast("Seeking is not supported on this live stream");
    return;
  }

  const minT = hasSeekable ? v.seekable.start(0) : 0;
  const maxT = isFinite(v.duration) && v.duration > 0
    ? Math.max(minT, v.duration - 0.5)
    : (hasSeekable ? v.seekable.end(v.seekable.length - 1) : 0);

  if (maxT <= minT) {
    showToast("Stream is still buffering — try seeking in a moment");
    return;
  }

  const nextTime = Math.max(minT, Math.min(maxT, (v.currentTime || 0) + deltaSec));
  if (typeof v.fastSeek === "function" && Math.abs(deltaSec) >= 10 && !state.hls) {
    try { v.currentTime = nextTime; } catch { v.fastSeek(nextTime); }
  } else {
    v.currentTime = nextTime;
  }
  pokePlayerHud();
}

function setPlayerSpeed(rate) {
  const v = document.getElementById("videoPlayer");
  if (v) v.playbackRate = Number(rate) || 1;
}

async function togglePiP() {
  const v = document.getElementById("videoPlayer");
  if (!v || !document.pictureInPictureEnabled) return showToast("Picture-in-Picture not supported in this browser");
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await v.requestPictureInPicture();
  } catch (err) {
    showToast("PiP unavailable right now");
  }
}

function toggleFullscreen() {
  const stage = document.getElementById("playerModal");
  if (!document.fullscreenElement) stage.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
}

async function exportBackup() {
  try {
    const data = await api("/api/backup/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "iptvmine-web-backup.json";
    a.click();
    showToast("Backup exported!");
  } catch (err) {
    showToast(err.message);
  }
}

async function importBackupFile(input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const res = await api("/api/backup/import", { method: "POST", body: JSON.stringify(data) });
    showToast(`Restored ${res.imported?.providers || 0} providers & ${res.imported?.favorites || 0} favorites!`);
    loadSettingsTab();
  } catch (err) {
    showToast("Invalid backup JSON: " + err.message);
  } finally {
    input.value = "";
  }
}

// ── v1.4.0 Episode Navigation, Copy URL, Global Search & Shortcuts ──────────
function playAdjacentEpisode(delta) {
  const nextIdx = state.episodeIndex + delta;
  if (nextIdx < 0 || nextIdx >= state.episodeQueue.length) return;
  const ep = state.episodeQueue[nextIdx];
  state.episodeIndex = nextIdx;
  closePlayer();
  resolveDirectLink(ep.link, ep.title, ep.type || "series");
}

async function copyCurrentStreamUrl() {
  if (!state.currentStreamUrl) return showToast("No active stream URL");
  try {
    await navigator.clipboard.writeText(state.currentStreamUrl);
    showToast("Stream URL copied! Paste into VLC or MX Player.");
  } catch {
    showToast("URL: " + state.currentStreamUrl.slice(0, 60));
  }
}

function openGlobalSearch() {
  document.getElementById("globalSearchModal").style.display = "flex";
  const inp = document.getElementById("globalSearchInput");
  inp.value = "";
  setTimeout(() => inp.focus(), 50);
}

function closeGlobalSearch() {
  document.getElementById("globalSearchModal").style.display = "none";
}

let globalSearchTimer = null;
let globalSearchSeq = 0;
function runGlobalSearch(immediate = false) {
  clearTimeout(globalSearchTimer);
  const q = document.getElementById("globalSearchInput").value.trim();
  const out = document.getElementById("globalSearchResults");
  if (!q) {
    out.innerHTML = `<div class="empty-state">Type to search across movies, series, Live TV channels, and saved items.</div>`;
    return;
  }
  out.innerHTML = `<div class="empty-state">Searching movies, series &amp; channels for "${escapeHtml(q)}"...</div>`;
  const delay = immediate ? 0 : 350;
  const seq = ++globalSearchSeq;
  globalSearchTimer = setTimeout(async () => {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (seq !== globalSearchSeq) return;
      const blocks = [];
      (data.movies || []).slice(0, 20).forEach((m) => {
        const title = cleanText(m.title);
        const itemObj = { title, image: m.image || "", link: m.link, providerUrl: m.provider_url, scraperValue: m.scraper_value };
        blocks.push(`<div class="list-row" tabindex="0" onclick='closeGlobalSearch(); openMovieDetail(${safeJsonAttr(itemObj)})'>
          <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
            ${m.image ? `<img referrerpolicy="no-referrer" src="${escapeHtml(m.image)}" alt="" style="width:42px;height:62px;object-fit:cover;border-radius:6px;flex-shrink:0;background:var(--surface-2);" onerror="this.remove()" />` : ""}
            <div class="row-info">
              <div class="row-title">${escapeHtml(title)}</div>
              <div class="row-sub"><span class="badge" style="margin-left:0;">${escapeHtml(m.scraper_name || m.scraper_value || "VOD")}</span></div>
            </div>
          </div>
          <button class="primary-btn">Open</button>
        </div>`);
      });
      (data.channels || []).slice(0, 12).forEach((c) => {
        blocks.push(`<div class="list-row" tabindex="0" onclick='closeGlobalSearch(); openPlayer(${safeJsonAttr(c.name)}, ${safeJsonAttr(c.group)}, ${safeJsonAttr([{link: c.url, server: c.source || "Live TV", headers: c.headers || {}}])}, "live")'>
          <div class="row-info"><div class="row-title">${escapeHtml(cleanText(c.name))} <span class="badge">LIVE</span></div><div class="row-sub">${escapeHtml(cleanText(c.group))}</div></div>
          <button class="primary-btn">${ICON_PLAY}<span>Play</span></button>
        </div>`);
      });
      (data.videos || []).forEach((v) => {
        blocks.push(`<div class="list-row" tabindex="0" onclick='closeGlobalSearch(); openPlayer(${safeJsonAttr(v.name)}, "My Video", ${safeJsonAttr([{link: v.url, server: "Direct", headers: {}}])}, "video")'>
          <div class="row-info"><div class="row-title">${escapeHtml(cleanText(v.name))} <span class="badge">VIDEO</span></div></div>
          <button class="primary-btn">${ICON_PLAY}<span>Play</span></button>
        </div>`);
      });
      (data.bookmarks || []).forEach((b) => {
        blocks.push(`<div class="list-row" tabindex="0" onclick='closeGlobalSearch(); openMovieDetail(${safeJsonAttr({title: b.title, image: b.poster, link: b.meta_link, providerUrl: b.provider_url, scraperValue: b.scraper_value})})'>
          <div class="row-info"><div class="row-title">${escapeHtml(cleanText(b.title))} <span class="badge">BOOKMARK</span></div></div>
          <button class="ghost-btn">Open</button>
        </div>`);
      });
      (data.history || []).slice(0, 6).forEach((h) => {
        blocks.push(`<div class="list-row" tabindex="0" onclick='closeGlobalSearch(); openPlayer(${safeJsonAttr(cleanText(h.title))}, ${safeJsonAttr(cleanText(h.subtitle || ""))}, ${safeJsonAttr([{link: h.stream_url, server: "Resume", headers: {}}])}, ${safeJsonAttr(h.media_type || "movie")}, ${safeJsonAttr({startSec: Number(h.position_sec || 0), poster: h.poster || "", provider_url: h.provider_url || "", scraper_value: h.scraper_value || "", meta_link: h.meta_link || ""})})'>
          <div class="row-info"><div class="row-title">${escapeHtml(cleanText(h.title))} <span class="badge">HISTORY</span></div></div>
          <button class="ghost-btn">${ICON_PLAY}<span>Resume</span></button>
        </div>`);
      });
      out.innerHTML = blocks.length ? blocks.join("") : `<div class="empty-state">No matches found for "${escapeHtml(q)}".</div>`;
    } catch (err) {
      if (seq !== globalSearchSeq) return;
      out.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
    }
  }, delay);
}

// Power-user & TV keyboard shortcuts
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag && ["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
  const playerOpen = document.getElementById("playerModal").style.display !== "none";
  if (e.key === "Escape" && document.getElementById("globalSearchModal").style.display !== "none") {
    closeGlobalSearch();
    return;
  }
  if (playerOpen) {
    if (e.key.toLowerCase() === "f") toggleFullscreen();
    else if (e.key.toLowerCase() === "m") {
      const v = document.getElementById("videoPlayer");
      if (v) v.muted = !v.muted;
    }
    return;
  }
  if (e.key === "/") {
    e.preventDefault();
    openGlobalSearch();
  } else if (e.key === "1") navigate("home");
  else if (e.key === "2") navigate("tv");
  else if (e.key === "3") navigate("movies");
  else if (e.key === "4") navigate("history");
  else if (e.key === "5") navigate("settings");
  else if (e.key.toLowerCase() === "t") toggleTvMode();
});

// ── v1.5.0 HLS Quality & Audio Switcher ─────────────────────────────────────
function setHlsQuality(val) {
  if (state.hls) {
    state.hls.currentLevel = Number(val);
    showToast(Number(val) === -1 ? "Quality: Auto" : `Quality switched`);
  }
}

function refreshHlsAudioTracks(hls) {
  const aSel = document.getElementById("playerAudioSelect");
  const tracks = hls?.audioTracks || [];
  if (!aSel || tracks.length <= 1) {
    if (aSel) aSel.style.display = "none";
    return;
  }
  aSel.style.display = "inline-block";
  aSel.innerHTML = tracks
    .map((t, idx) => `<option value="${idx}" ${idx === hls.audioTrack ? "selected" : ""}>${escapeHtml(t.name || t.lang || `Audio ${idx + 1}`)}</option>`)
    .join("");
}

function setHlsAudioTrack(val) {
  if (state.hls) {
    state.hls.audioTrack = Number(val);
    showToast("Audio track switched");
  }
}

// ── v1.5.0 Subtitles (.srt / .vtt -> WEBVTT + Style + Sync Offset) ──────────
function toggleSubtitlePanel() {
  const p = document.getElementById("subtitlePanel");
  p.style.display = p.style.display === "none" ? "block" : "none";
}

function applySubtitleStyle() {
  const size = document.getElementById("subSizeRange").value + "px";
  const color = document.getElementById("subColorSelect").value;
  document.getElementById("subSizeVal").textContent = size;
  document.documentElement.style.setProperty("--sub-size", size);
  document.documentElement.style.setProperty("--sub-color", color);
}

async function loadLocalSubtitle(input) {
  const file = input.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.subSource = { type: "text", text };
  state.subOffsetMs = 0;
  await applyConvertedSubtitle();
  input.value = "";
}

async function loadRemoteSubtitle() {
  const url = document.getElementById("subUrlInput").value.trim();
  if (!url) return showToast("Enter a subtitle URL (.srt or .vtt)");
  state.subSource = { type: "url", url };
  state.subOffsetMs = 0;
  await applyConvertedSubtitle();
}

async function shiftSubtitleOffset(deltaMs) {
  if (!state.subSource) return showToast("Load a subtitle file or URL first");
  state.subOffsetMs += deltaMs;
  await applyConvertedSubtitle();
}

async function applyConvertedSubtitle() {
  if (!state.subSource) return;
  document.getElementById("subOffsetVal").textContent = `${(state.subOffsetMs / 1000).toFixed(1)}s`;
  try {
    const body = state.subSource.type === "text"
      ? { text: state.subSource.text, offset_ms: state.subOffsetMs }
      : { url: state.subSource.url, offset_ms: state.subOffsetMs };
    const resp = await fetch("/api/subtitles/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || "Subtitle conversion failed");
    }
    const vttText = await resp.text();
    const video = document.getElementById("videoPlayer");
    video.querySelectorAll("track[data-custom-sub='1']").forEach((t) => t.remove());
    if (state.subBlobUrl) URL.revokeObjectURL(state.subBlobUrl);
    state.subBlobUrl = URL.createObjectURL(new Blob([vttText], { type: "text/vtt" }));
    const track = document.createElement("track");
    track.kind = "subtitles";
    track.label = "Custom";
    track.srclang = "en";
    track.src = state.subBlobUrl;
    track.default = true;
    track.dataset.customSub = "1";
    video.appendChild(track);
    setTimeout(() => {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = i === video.textTracks.length - 1 ? "showing" : "disabled";
      }
    }, 80);
    applySubtitleStyle();
    showToast(`Subtitles active (offset ${(state.subOffsetMs / 1000).toFixed(1)}s)`);
  } catch (err) {
    showToast(err.message);
  }
}

function clearSubtitles(silent = false) {
  const video = document.getElementById("videoPlayer");
  if (video) {
    video.querySelectorAll("track[data-custom-sub='1']").forEach((t) => t.remove());
    for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = "disabled";
  }
  if (state.subBlobUrl) {
    URL.revokeObjectURL(state.subBlobUrl);
    state.subBlobUrl = null;
  }
  state.subSource = null;
  state.subOffsetMs = 0;
  const offEl = document.getElementById("subOffsetVal");
  if (offEl) offEl.textContent = "0.0s";
  if (!silent) showToast("Subtitles turned off");
}

// ── v1.5.0 Custom Channel Groups, Favorite Reordering & Hidden Channels ─────
async function promptCreateCustomGroup() {
  const name = window.prompt("New Custom Channel Group name (e.g. Family, News, Sports):");
  if (!name || !name.trim()) return;
  try {
    await api("/api/custom-groups", { method: "POST", body: JSON.stringify({ name: name.trim() }) });
    showToast(`Created group "${name.trim()}"`);
    if (document.getElementById("groupPickerModal").style.display !== "none" && state.groupPickerChannel) {
      openGroupPicker(state.groupPickerChannel);
    } else if (state.currentTab === "tv") {
      loadChannels(false);
    }
  } catch (err) {
    showToast(err.message);
  }
}

async function openGroupPicker(ch) {
  state.groupPickerChannel = ch;
  const modal = document.getElementById("groupPickerModal");
  modal.style.display = "flex";
  document.getElementById("groupPickerChannelName").textContent = cleanText(ch.name || "");
  const res = await api("/api/custom-groups");
  state.customGroups = res.groups || [];
  const list = document.getElementById("groupPickerList");
  if (!state.customGroups.length) {
    list.innerHTML = `<div class="empty-state">No custom groups yet. Click "+ New Group" to create one.</div>`;
    return;
  }
  list.innerHTML = state.customGroups
    .map((g) => {
      const inGroup = (g.channels || []).some((x) => x.url === ch.url);
      return `<div class="list-row">
        <div class="row-info"><div class="row-title">${escapeHtml(g.name)}</div><div class="row-sub">${(g.channels || []).length} channels</div></div>
        <div class="row-actions">
          <button class="${inGroup ? "danger-btn" : "primary-btn"}" onclick="toggleChannelInGroup(${g.id}, ${!inGroup})">${inGroup ? "Remove" : "Add"}</button>
          <button class="icon-btn" title="Delete group" onclick="deleteCustomGroup(${g.id})">Del</button>
        </div>
      </div>`;
    })
    .join("");
}

function closeGroupPickerModal() {
  document.getElementById("groupPickerModal").style.display = "none";
}

async function toggleChannelInGroup(groupId, member) {
  if (!state.groupPickerChannel) return;
  await api(`/api/custom-groups/${groupId}/channels`, {
    method: "POST",
    body: JSON.stringify({ channel: state.groupPickerChannel, member }),
  });
  showToast(member ? "Added to group" : "Removed from group");
  await openGroupPicker(state.groupPickerChannel);
  if (state.currentTab === "tv") loadChannels(false);
}

async function deleteCustomGroup(groupId) {
  await api(`/api/custom-groups/${groupId}`, { method: "DELETE" });
  showToast("Custom group deleted");
  if (state.tvGroup === `custom:${groupId}`) state.tvGroup = "All";
  if (state.groupPickerChannel) await openGroupPicker(state.groupPickerChannel);
  if (state.currentTab === "tv") loadChannels(false);
}

async function moveFavorite(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= state.favoritesList.length) return;
  const arr = state.favoritesList.slice();
  const [item] = arr.splice(index, 1);
  arr.splice(target, 0, item);
  await api("/api/favorites/reorder", { method: "POST", body: JSON.stringify({ urls: arr.map((x) => x.url) }) });
  loadChannels(false);
}

async function hideChannel(url, name) {
  await api("/api/channels/hidden", { method: "POST", body: JSON.stringify({ url, hidden: true, name }) });
  showToast(`Hidden "${cleanText(name)}"`);
  if (state.currentTab === "tv") loadChannels(false);
}

async function openHiddenChannelsModal() {
  const modal = document.getElementById("hiddenChannelsModal");
  modal.style.display = "flex";
  const res = await api("/api/channels/hidden");
  state.hiddenChannels = res.hidden || [];
  const el = document.getElementById("hiddenChannelsList");
  el.innerHTML = state.hiddenChannels.length
    ? state.hiddenChannels
        .map(
          (h) => `<div class="list-row">
            <div class="row-info"><div class="row-title">${escapeHtml(cleanText(h.name || h.url))}</div><div class="row-sub">${escapeHtml(h.url)}</div></div>
            <button class="primary-btn" onclick='unhideChannel(${safeJsonAttr(h.url)})'>Unhide</button>
          </div>`
        )
        .join("")
    : `<div class="empty-state">No hidden channels.</div>`;
}

function closeHiddenChannelsModal() {
  document.getElementById("hiddenChannelsModal").style.display = "none";
}

async function unhideChannel(url) {
  await api("/api/channels/hidden", { method: "POST", body: JSON.stringify({ url, hidden: false }) });
  showToast("Channel restored");
  await openHiddenChannelsModal();
  if (state.currentTab === "tv") loadChannels(false);
}


// ── v2.0.0 Auth, Email OTP Verification & Admin Dashboard (with Admin OTP Gate) ─

async function refreshAuthState() {
  try {
    const { user } = await api("/api/auth/me");
    state.currentUser = user || null;
  } catch {
    state.currentUser = null;
  }
  updateAuthNavbar();
}

function updateAuthNavbar() {
  const u = state.currentUser;
  const loginBtn = document.getElementById("authLoginNavBtn");
  const regBtn = document.getElementById("authRegisterNavBtn");
  const pill = document.getElementById("authUserPill");
  const logoutBtn = document.getElementById("authLogoutNavBtn");
  const adminBtn = document.getElementById("adminDashNavBtn");

  if (u) {
    if (loginBtn) loginBtn.style.display = "none";
    if (regBtn) regBtn.style.display = "none";
    if (pill) {
      pill.style.display = "inline-flex";
      pill.textContent = u.name || u.email;
    }
    if (logoutBtn) logoutBtn.style.display = "inline-flex";
    if (adminBtn) adminBtn.style.display = u.is_default_admin ? "inline-flex" : "none";
  } else {
    if (loginBtn) loginBtn.style.display = "inline-flex";
    if (regBtn) regBtn.style.display = "inline-flex";
    if (pill) pill.style.display = "none";
    if (logoutBtn) logoutBtn.style.display = "none";
    if (adminBtn) adminBtn.style.display = "none";
  }
}

function _setAuthAlert(id, msg, isSuccess = false) {
  const el = document.getElementById(id);
  if (!el) return;
  if (!msg) {
    el.style.display = "none";
    return;
  }
  el.textContent = msg;
  el.classList.toggle("success", isSuccess);
  el.style.display = "block";
}

async function submitRegister() {
  const name = document.getElementById("regName").value.trim();
  const email = document.getElementById("regEmail").value.trim();
  const password = document.getElementById("regPassword").value;
  const btn = document.getElementById("regSubmitBtn");
  _setAuthAlert("regError", "");
  if (btn) { btn.disabled = true; btn.textContent = "Sending OTP..."; }
  try {
    const res = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    state.pendingVerifyEmail = res.email || email;
    document.getElementById("verifyEmailInput").value = state.pendingVerifyEmail;
    document.getElementById("verifyEmailDisplay").textContent = state.pendingVerifyEmail;
    document.getElementById("verifyOtpInput").value = "";
    _setAuthAlert(
      "verifyError",
      res.otp_delivered
        ? "OTP sent to your email! Enter the 6-digit code below."
        : `Account created. OTP dispatch note: ${res.otp_warning || "check OTP service logs"}.`,
      res.otp_delivered
    );
    navigate("verify-email", true);
  } catch (err) {
    _setAuthAlert("regError", err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Register & Send OTP"; }
  }
}

async function submitVerifyEmailOtp() {
  const email = document.getElementById("verifyEmailInput").value.trim() || state.pendingVerifyEmail;
  const otp = document.getElementById("verifyOtpInput").value.trim();
  const btn = document.getElementById("verifySubmitBtn");
  _setAuthAlert("verifyError", "");
  if (btn) { btn.disabled = true; btn.textContent = "Verifying..."; }
  try {
    const res = await api("/api/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ email, otp }),
    });
    state.currentUser = res.user;
    updateAuthNavbar();
    showToast("Email verified! You are now signed in.");
    navigate("home", true);
  } catch (err) {
    _setAuthAlert("verifyError", err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Verify Email"; }
  }
}

async function resendEmailOtp() {
  const email = document.getElementById("verifyEmailInput").value.trim() || state.pendingVerifyEmail;
  if (!email) return showToast("Enter your email first");
  try {
    const res = await api("/api/auth/resend-otp", { method: "POST", body: JSON.stringify({ email }) });
    _setAuthAlert(
      "verifyError",
      res.otp_delivered ? "A fresh OTP has been sent to your email." : `OTP service warning: ${res.otp_warning}`,
      res.otp_delivered
    );
  } catch (err) {
    _setAuthAlert("verifyError", err.message);
  }
}

async function submitLogin() {
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  const btn = document.getElementById("loginSubmitBtn");
  _setAuthAlert("loginError", "");
  if (btn) { btn.disabled = true; btn.textContent = "Signing in..."; }
  try {
    const resp = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (data.needs_verification) {
        state.pendingVerifyEmail = data.email || email;
        document.getElementById("verifyEmailInput").value = state.pendingVerifyEmail;
        document.getElementById("verifyEmailDisplay").textContent = state.pendingVerifyEmail;
        _setAuthAlert("verifyError", data.error || "Please verify your email OTP.");
        navigate("verify-email", true);
        return;
      }
      throw new Error(data.error || "Sign in failed");
    }
    state.currentUser = data.user;
    clearClientContentCache();
    updateAuthNavbar();
    showToast(`Welcome back, ${data.user?.name || "User"}!`);
    navigate("home", true);
  } catch (err) {
    _setAuthAlert("loginError", err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Sign In"; }
  }
}

async function logoutUser() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {}
  state.currentUser = null;
  clearClientContentCache();
  try { sessionStorage.removeItem("iptvmine_last_detail"); } catch {}
  updateAuthNavbar();
  showToast("Signed out");
  if (state.currentTab === "admin") navigate("home", true);
}

// ── Admin Dashboard Flow (Click Button -> Auto-Send OTP to Default Admin Email -> Unlock) ─

function openAdminDashboardFlow() {
  navigate("admin", true);
}

async function initAdminPage() {
  await refreshAuthState();
  const u = state.currentUser;
  const gate = document.getElementById("adminOtpGate");
  const content = document.getElementById("adminDashboardContent");

  if (!u || !u.is_default_admin) {
    if (gate) gate.style.display = "none";
    if (content) content.style.display = "none";
    showToast("Sign in with the default administrator email to access the Admin Dashboard.");
    navigate("login", true);
    return;
  }

  if (u.admin_otp_verified) {
    gate.style.display = "none";
    content.style.display = "block";
    loadAdminDashboard();
  } else {
    content.style.display = "none";
    gate.style.display = "block";
    document.getElementById("adminOtpInput").value = "";
    await requestAdminOtp(false);
  }
}

async function requestAdminOtp(isResend = false) {
  _setAuthAlert("adminOtpError", "Sending Admin OTP to default admin email...", true);
  try {
    const res = await api("/api/admin/request-otp", { method: "POST" });
    document.getElementById("adminOtpGateDesc").textContent = `A 6-digit Admin OTP was dispatched to ${res.email}. Enter it below to unlock the dashboard.`;
    _setAuthAlert(
      "adminOtpError",
      res.otp_delivered
        ? (isResend ? "New Admin OTP sent!" : "Admin OTP sent! Check your inbox.")
        : `Admin OTP generated (delivery note: ${res.otp_warning || "check OTP service"}).`,
      res.otp_delivered
    );
  } catch (err) {
    _setAuthAlert("adminOtpError", err.message);
  }
}

async function submitAdminOtp() {
  const otp = document.getElementById("adminOtpInput").value.trim();
  const btn = document.getElementById("adminOtpVerifyBtn");
  _setAuthAlert("adminOtpError", "");
  if (btn) { btn.disabled = true; btn.textContent = "Verifying..."; }
  try {
    const res = await api("/api/admin/verify-otp", { method: "POST", body: JSON.stringify({ otp }) });
    state.currentUser = res.user;
    updateAuthNavbar();
    document.getElementById("adminOtpGate").style.display = "none";
    document.getElementById("adminDashboardContent").style.display = "block";
    showToast("Admin Dashboard unlocked!");
    loadAdminDashboard();
  } catch (err) {
    _setAuthAlert("adminOtpError", err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Verify & Open Admin Dashboard"; }
  }
}

function switchAdminSubTab(sub) {
  state.adminSubTab = sub;
  ["users", "visitors", "audit"].forEach((k) => {
    const panel = document.getElementById(`adminSub-${k}`);
    const btn = document.getElementById(`adminTabBtn-${k}`);
    if (panel) panel.style.display = k === sub ? "block" : "none";
    if (btn) btn.classList.toggle("active", k === sub);
  });
  if (sub === "users") loadAdminUsers();
  else if (sub === "visitors") loadAdminVisitorLogs();
  else if (sub === "audit") loadAdminAuditLogs();
}

function _fmtTs(ts) {
  if (!ts) return "—";
  try { return new Date(ts * 1000).toLocaleString(); } catch { return "—"; }
}

async function loadAdminDashboard() {
  try {
    const { stats, admin_email } = await api("/api/admin/overview");
    const hdr = document.getElementById("adminHeaderEmail");
    if (hdr) hdr.textContent = `Signed in as Administrator: ${admin_email}`;
    const el = document.getElementById("adminOverviewStats");
    if (el) {
      el.innerHTML = `
        <div class="stat-card"><div class="stat-val">${stats.total_users}</div><div class="stat-label">Registered Users (${stats.verified_users} verified)</div></div>
        <div class="stat-card"><div class="stat-val">${stats.unique_ips}</div><div class="stat-label">Unique Visitor IPs</div></div>
        <div class="stat-card"><div class="stat-val">${stats.visits_24h}</div><div class="stat-label">Visits (Last 24h)</div></div>
        <div class="stat-card"><div class="stat-val">${stats.total_visits}</div><div class="stat-label">Total Page Visits (${stats.guest_visits} guest)</div></div>`;
    }
    switchAdminSubTab(state.adminSubTab || "users");
  } catch (err) {
    showToast(err.message);
  }
}

async function loadAdminUsers() {
  const tbody = document.getElementById("adminUsersTbody");
  if (!tbody) return;
  const q = (document.getElementById("adminUserSearch")?.value || "").trim();
  try {
    const { users } = await api(`/api/admin/users?q=${encodeURIComponent(q)}`);
    if (!users.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center;padding:20px;">No users found.</td></tr>`;
      return;
    }
    tbody.innerHTML = users
      .map((u) => `<tr>
        <td><strong>${escapeHtml(u.name)}</strong><div class="muted" style="font-size:0.82rem;">${escapeHtml(u.email)}</div></td>
        <td><span class="badge" style="margin-left:0;">${escapeHtml(u.role.toUpperCase())}</span></td>
        <td>
          <span class="badge" style="margin-left:0;">${u.is_verified ? "VERIFIED" : "UNVERIFIED"}</span>
          <span class="badge">${u.is_active ? "ACTIVE" : "SUSPENDED"}</span>
        </td>
        <td>${escapeHtml(u.last_ip || "—")}<div class="muted" style="font-size:0.8rem;">${escapeHtml(u.last_location || "")}</div></td>
        <td>
          <div class="row-actions">
            ${!u.is_verified ? `<button class="ghost-btn" onclick="adminUpdateUser(${u.id}, {is_verified: true})">Verify</button>` : ""}
            <button class="ghost-btn" onclick="adminUpdateUser(${u.id}, {is_active: ${u.is_active ? "false" : "true"}})">${u.is_active ? "Suspend" : "Activate"}</button>
            <button class="danger-btn" onclick="adminDeleteUser(${u.id}, ${safeJsonAttr(u.email)})">Delete</button>
          </div>
        </td>
      </tr>`)
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function adminUpdateUser(id, body) {
  try {
    await api(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    showToast("User updated");
    loadAdminUsers();
  } catch (err) {
    showToast(err.message);
  }
}

async function adminDeleteUser(id, email) {
  if (!confirm(`Delete user ${email}?`)) return;
  try {
    await api(`/api/admin/users/${id}`, { method: "DELETE" });
    showToast("User deleted");
    loadAdminUsers();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadAdminVisitorLogs() {
  const tbody = document.getElementById("adminVisitorLogsTbody");
  if (!tbody) return;
  const q = (document.getElementById("adminLogSearch")?.value || "").trim();
  try {
    const { logs } = await api(`/api/admin/logs?q=${encodeURIComponent(q)}`);
    if (!logs.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px;">No visitor logs yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = logs
      .map((l) => {
        const loc = [l.city, l.region, l.country].filter(Boolean).join(", ") || "Unknown";
        return `<tr>
          <td style="white-space:nowrap;font-size:0.82rem;">${escapeHtml(_fmtTs(l.created_at))}</td>
          <td><code>${escapeHtml(l.ip)}</code></td>
          <td>${escapeHtml(loc)}${l.isp ? `<div class="muted" style="font-size:0.78rem;">${escapeHtml(l.isp)}</div>` : ""}</td>
          <td><code>${escapeHtml(l.method)} ${escapeHtml(l.path)}</code></td>
          <td>${l.user_email ? escapeHtml(l.user_email) : `<span class="badge" style="margin-left:0;">GUEST</span>`}</td>
          <td class="muted" style="font-size:0.78rem;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(l.user_agent)}">${escapeHtml(l.user_agent)}</td>
        </tr>`;
      })
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function clearAdminVisitorLogs() {
  if (!confirm("Clear all visitor logs?")) return;
  try {
    await api("/api/admin/logs", { method: "DELETE" });
    showToast("Visitor logs cleared");
    loadAdminDashboard();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadAdminAuditLogs() {
  const tbody = document.getElementById("adminAuditLogsTbody");
  if (!tbody) return;
  try {
    const { audit } = await api("/api/admin/audit");
    if (!audit.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center;padding:20px;">No audit logs yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = audit
      .map((a) => `<tr>
        <td style="white-space:nowrap;font-size:0.82rem;">${escapeHtml(_fmtTs(a.created_at))}</td>
        <td><span class="badge" style="margin-left:0;">${escapeHtml(a.action)}</span></td>
        <td>${escapeHtml(a.actor_email || "—")}</td>
        <td>${escapeHtml(a.target || "—")}</td>
        <td><code>${escapeHtml(a.ip || "—")}</code></td>
        <td class="muted" style="font-size:0.82rem;">${escapeHtml(a.details || "")}</td>
      </tr>`)
      .join("");
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}


// ── v2.3.0 Cinema Full-Bleed OTT Player HUD Controller ──────────────────────

function setCinemaBuffering(active, text = "Loading stream...") {
  const modal = document.getElementById("playerModal");
  const el = document.getElementById("cinemaBuffering");
  const txt = document.getElementById("cinemaBufferingText");
  if (modal) modal.classList.toggle("is-buffering", Boolean(active));
  if (el) el.style.display = active ? "flex" : "none";
  if (txt && text) txt.textContent = text;
}

function _fmtPlayerClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function pokePlayerHud() {
  const modal = document.getElementById("playerModal");
  if (!modal || modal.style.display === "none") return;
  modal.classList.remove("hud-hidden");
  clearTimeout(state.hudHideTimer);
  state.hudHideTimer = null;
  const video = document.getElementById("videoPlayer");
  if (video && !video.paused) {
    state.hudHideTimer = setTimeout(() => {
      const subOpen = document.getElementById("subtitlePanel")?.style.display !== "none";
      const epOpen = document.getElementById("playerEpisodesDrawer")?.style.display !== "none";
      if (!subOpen && !epOpen && video && !video.paused) {
        modal.classList.add("hud-hidden");
      }
      state.hudHideTimer = null;
    }, 5000);
  }
}

function _syncCinemaPlayIcons() {
  const v = document.getElementById("videoPlayer");
  const paused = !v || v.paused;
  const playSvg = '<polygon points="6,4 20,12 6,20"/>';
  const pauseSvg = '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>';
  const btn = document.getElementById("cinemaPlayBtn");
  const cIcon = document.getElementById("cinemaCenterIcon");
  if (btn) btn.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">${paused ? playSvg : pauseSvg}</svg>`;
  if (cIcon) cIcon.innerHTML = paused ? playSvg : pauseSvg;
  const modal = document.getElementById("playerModal");
  if (modal) modal.classList.toggle("is-paused", paused);
}

function toggleVideoPlayPause() {
  const v = document.getElementById("videoPlayer");
  if (!v) return;
  if (v.paused) v.play().catch(() => {});
  else v.pause();
  _syncCinemaPlayIcons();
  pokePlayerHud();
}

function toggleMute() {
  const v = document.getElementById("videoPlayer");
  if (!v) return;
  v.muted = !v.muted;
  const volEl = document.getElementById("cinemaVolRange");
  if (volEl) volEl.value = v.muted ? "0" : String(v.volume);
}

function setPlayerVolume(val) {
  const v = document.getElementById("videoPlayer");
  if (!v) return;
  const n = Math.max(0, Math.min(1, Number(val)));
  v.volume = n;
  v.muted = n === 0;
}

function onCinemaSeekInput(val) {
  const v = document.getElementById("videoPlayer");
  if (!v || !v.duration) return;
  v.currentTime = (Number(val) / 1000) * v.duration;
  pokePlayerHud();
}

function seekFromBarClick(e) {
  const wrap = document.getElementById("cinemaSeekWrap");
  const v = document.getElementById("videoPlayer");
  if (!wrap || !v || !v.duration) return;
  const rect = wrap.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  v.currentTime = ratio * v.duration;
  pokePlayerHud();
}

function toggleAutoNext() {
  state.autoNext = !state.autoNext;
  const btn = document.getElementById("autoNextToggleBtn");
  if (btn) btn.classList.toggle("active", state.autoNext);
  showToast(state.autoNext ? "Auto Next enabled" : "Auto Next disabled");
}

function togglePlayerEpisodesDrawer() {
  const drawer = document.getElementById("playerEpisodesDrawer");
  const list = document.getElementById("playerEpisodesList");
  if (!drawer || !list) return;
  const show = drawer.style.display === "none";
  drawer.style.display = show ? "block" : "none";
  if (show) {
    list.innerHTML = (state.episodeQueue || [])
      .map((ep, i) => `<div class="list-row ${i === state.episodeIndex ? "active-ep-row" : ""}" onclick="playQueuedEpisode(${i})">
        <div class="row-info"><div class="row-title">${escapeHtml(ep.title)}</div></div>
        <button class="primary-btn">${i === state.episodeIndex ? "Playing" : "Play"}</button>
      </div>`)
      .join("");
  }
}

function playQueuedEpisode(idx) {
  const ep = state.episodeQueue[idx];
  if (!ep) return;
  state.episodeIndex = idx;
  const drawer = document.getElementById("playerEpisodesDrawer");
  if (drawer) drawer.style.display = "none";
  closePlayer();
  resolveDirectLink(ep.link, ep.title, ep.type || "series");
}

let _cinemaBound = false;
function bindCinemaPlayerEvents() {
  const v = document.getElementById("videoPlayer");
  if (!v || _cinemaBound) {
    _syncCinemaPlayIcons();
    return;
  }
  _cinemaBound = true;
  const updateProgress = () => {
    const cur = (state._transcodeStartOffset || 0) + (v.currentTime || 0);
    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const curEl = document.getElementById("cinemaCurTime");
    const durEl = document.getElementById("cinemaDurTime");
    const fill = document.getElementById("cinemaSeekFill");
    const range = document.getElementById("cinemaSeekRange");
    const bufEl = document.getElementById("cinemaSeekBuffered");
    if (curEl) curEl.textContent = _fmtPlayerClock(cur);
    if (durEl) durEl.textContent = dur ? _fmtPlayerClock(dur) : "LIVE";
    if (dur > 0) {
      const pct = Math.min(100, (cur / dur) * 100);
      if (fill) fill.style.width = `${pct}%`;
      if (range) range.value = String(Math.round(pct * 10));
      if (bufEl && v.buffered && v.buffered.length) {
        const bEnd = v.buffered.end(v.buffered.length - 1);
        bufEl.style.width = `${Math.min(100, (bEnd / dur) * 100)}%`;
      }
    }
  };
  v.addEventListener("timeupdate", () => {
    updateProgress();
    const modal = document.getElementById("playerModal");
    if (modal && modal.style.display !== "none" && !v.paused && !modal.classList.contains("hud-hidden") && !state.hudHideTimer) {
      pokePlayerHud();
    }
  });
  v.addEventListener("progress", updateProgress);
  v.addEventListener("loadedmetadata", updateProgress);
  v.addEventListener("loadstart", () => setCinemaBuffering(true, "Loading stream..."));
  v.addEventListener("waiting", () => setCinemaBuffering(true, "Buffering..."));
  v.addEventListener("stalled", () => setCinemaBuffering(true, "Buffering..."));
  v.addEventListener("canplay", () => setCinemaBuffering(false));
  v.addEventListener("playing", () => { setCinemaBuffering(false); _syncCinemaPlayIcons(); pokePlayerHud(); });
  v.addEventListener("error", () => setCinemaBuffering(false));
  v.addEventListener("play", () => { _syncCinemaPlayIcons(); pokePlayerHud(); });
  v.addEventListener("pause", () => { setCinemaBuffering(false); _syncCinemaPlayIcons(); pokePlayerHud(); });
  _syncCinemaPlayIcons();
}
