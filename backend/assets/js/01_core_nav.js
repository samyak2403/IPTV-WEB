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
  state.homeRowPages = {};
  state.homeRowExhausted = {};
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
  homeRowExhausted: {},
  _loadingHomeMore: false,
  _loadingMoviesMore: false,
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
  detailBackTab: "home",
  currentPerson: null,
  personBackTab: "detail",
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
const DEVICE_MODES = ["auto", "android", "desktop", "tv"];
const DEVICE_MODE_LABELS = { auto: "Auto", android: "Android", desktop: "Desktop", tv: "TV" };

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
  extensions: { path: "/extensions", title: "Providers & Extensions — IPTVMine Pro" },
  settings: { path: "/settings", title: "Settings — IPTVMine Pro" },
  detail: { path: "/detail", title: "Details — IPTVMine Pro" },
  person: { path: "/person", title: "Person — IPTVMine Pro" },
  search: { path: "/search", title: "Search — IPTVMine Pro" },
  login: { path: "/login", title: "Sign In — IPTVMine Pro" },
  register: { path: "/register", title: "Register — IPTVMine Pro" },
  "verify-email": { path: "/verify-email", title: "Verify Email — IPTVMine Pro" },
  admin: { path: "/admin", title: "Admin Dashboard — IPTVMine Pro" },
  terms: { path: "/terms", title: "Terms of Service — IPTVMine Pro" },
  policy: { path: "/policy", title: "Privacy Policy — IPTVMine Pro" },
};

function tabFromPath(pathname) {
  const p = String(pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (p === "/live" || p === "/tv") return "tv";
  if (p === "/movies") return "movies";
  if (p === "/history" || p === "/bookmarks") return "history";
  if (p === "/extensions" || p === "/providers") return "extensions";
  if (p === "/settings") return "settings";
  if (p === "/detail") return "detail";
  if (p === "/person") return "person";
  if (p === "/search") return "search";
  if (p === "/login") return "login";
  if (p === "/register") return "register";
  if (p === "/verify-email") return "verify-email";
  if (p === "/admin") return "admin";
  if (p === "/terms") return "terms";
  if (p === "/policy" || p === "/privacy") return "policy";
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
  if (safeTab === "person" && !state.currentPerson) {
    try {
      const savedP = JSON.parse(sessionStorage.getItem("iptvmine_last_person") || "null");
      if (savedP && savedP.name) {
        openPersonPage(savedP.name, savedP.role || "", savedP.image || "", false);
        return;
      }
    } catch {}
    safeTab = "home";
  }
  if (state.currentTab && state.currentTab !== "detail" && state.currentTab !== "person") {
    uiCache.scrollByTab[state.currentTab] = window.scrollY || 0;
    if (safeTab === "detail") state.previousTab = state.currentTab;
  }
  state.currentTab = safeTab;
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${safeTab}`));
  const activeNavTab = (safeTab === "detail" || safeTab === "person") ? (state.previousTab || "home") : safeTab;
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
  else if (safeTab === "extensions") loadExtensionsPage();
  else if (safeTab === "settings") loadSettingsTab();
  else if (safeTab === "search") setTimeout(() => document.getElementById("globalSearchInput")?.focus(), 50);
  else if (safeTab === "admin") initAdminPage();
  const savedY = uiCache.scrollByTab[safeTab] || 0;
  requestAnimationFrame(() => {
    window.scrollTo(0, savedY);
    _syncAutoLoadMoreObservers();
  });
}

window.addEventListener("popstate", (e) => {
  const tab = e.state?.tab || tabFromPath(window.location.pathname);
  navigate(tab, false);
});

function applyTheme(theme) {
  const t = THEMES.includes(theme) ? theme : "amoled";
  document.documentElement.setAttribute("data-theme", t);
  const btn = document.getElementById("themeBtn");
  if (btn) btn.textContent = t.toUpperCase();
  const sel = document.getElementById("themeSelect");
  if (sel) sel.value = t;
  document.querySelectorAll("[data-theme-opt]").forEach((el) => {
    const active = el.dataset.themeOpt === t;
    el.classList.toggle("is-active", active);
    el.setAttribute("aria-pressed", active ? "true" : "false");
  });
  state.settings.theme = t;
  return t;
}

async function setTheme(theme, silent = false) {
  const t = applyTheme(theme);
  await api("/api/settings", { method: "POST", body: JSON.stringify({ theme: t }) }).catch(() => {});
  if (!silent) showToast(`Theme: ${t.toUpperCase()}`);
}

async function cycleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") || "amoled";
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  await setTheme(next, true);
}

function normalizeDeviceMode(mode) {
  const m = String(mode || "auto").toLowerCase();
  return DEVICE_MODES.includes(m) ? m : "auto";
}

function applyDeviceMode(mode) {
  const m = normalizeDeviceMode(mode);
  document.body.classList.remove("tv-mode", "device-android", "device-desktop");
  if (m === "tv") document.body.classList.add("tv-mode");
  else if (m === "android") document.body.classList.add("device-android");
  else if (m === "desktop") document.body.classList.add("device-desktop");
  const btn = document.getElementById("tvModeBtn");
  if (btn) btn.textContent = DEVICE_MODE_LABELS[m] || "Auto";
  const sel = document.getElementById("deviceModeSelect");
  if (sel) sel.value = m;
  document.querySelectorAll("[data-mode-opt]").forEach((el) => {
    const active = el.dataset.modeOpt === m;
    el.classList.toggle("is-active", active);
    el.setAttribute("aria-pressed", active ? "true" : "false");
  });
  state.settings.tv_mode = m;
  try { localStorage.setItem("iptvmine_device_mode", m); } catch {}
  return m;
}

async function setDeviceMode(mode, silent = false) {
  const m = applyDeviceMode(mode);
  await api("/api/settings", { method: "POST", body: JSON.stringify({ tv_mode: m }) }).catch(() => {});
  if (!silent) showToast(`Layout: ${DEVICE_MODE_LABELS[m]} mode`);
}

async function cycleDeviceMode() {
  const cur = normalizeDeviceMode(state.settings?.tv_mode);
  const next = DEVICE_MODES[(DEVICE_MODES.indexOf(cur) + 1) % DEVICE_MODES.length];
  await setDeviceMode(next);
}

async function toggleTvMode() {
  const cur = normalizeDeviceMode(state.settings?.tv_mode);
  await setDeviceMode(cur === "tv" ? "auto" : "tv");
}

// ── Home Tab ────────────────────────────────────────────────────────────────

const ICON_MENU_CHECK = '<svg class="svg-icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

function closeHeaderExtMenu() {
  const menu = document.getElementById("navExtMenu");
  const trigger = document.getElementById("navExtTrigger");
  if (menu) menu.style.display = "none";
  if (trigger) {
    trigger.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
  }
}

function toggleHeaderExtMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById("navExtMenu");
  const trigger = document.getElementById("navExtTrigger");
  if (!menu || !trigger) return;
  const open = menu.style.display === "none" || !menu.style.display;
  if (open) {
    renderHeaderExtMenu();
    menu.style.display = "flex";
    trigger.classList.add("is-open");
    trigger.setAttribute("aria-expanded", "true");
    if (!(state.movieScrapers || []).length) loadHeaderExtensions();
  } else {
    closeHeaderExtMenu();
  }
}

function renderHeaderExtMenu() {
  const labelEl = document.getElementById("navExtLabel");
  const menu = document.getElementById("navExtMenu");
  const installed = state.movieScrapers || [];
  const activeVal = state.settings?.selected_extension || state.selectedScraper?.value || installed[0]?.value || "";
  const activeExt = installed.find((e) => e.value === activeVal) || installed[0] || null;
  if (labelEl) {
    labelEl.textContent = activeExt ? cleanText(activeExt.display_name || activeExt.value) : "No Extension";
  }
  if (!menu) return;
  if (!installed.length) {
    menu.innerHTML = `<button type="button" class="nav-ext-item" onclick="closeHeaderExtMenu(); navigate('extensions')">
      <span class="nav-ext-item-bar"></span>
      <span class="nav-ext-item-name">Install Extensions...</span>
    </button>`;
    return;
  }
  menu.innerHTML = installed
    .map((ext) => {
      const isAct = activeExt && ext.value === activeExt.value;
      return `<button type="button" class="nav-ext-item${isAct ? " is-active" : ""}" role="option" aria-selected="${isAct ? "true" : "false"}" onclick='selectHeaderExtension(${safeJsonAttr(ext.value)})'>
        <span class="nav-ext-item-bar" aria-hidden="true"></span>
        ${renderExtensionIcon(ext, "sm")}
        <span class="nav-ext-item-name">${escapeHtml(cleanText(ext.display_name || ext.value))}</span>
        <span class="nav-ext-item-check" aria-hidden="true">${isAct ? ICON_MENU_CHECK : ""}</span>
      </button>`;
    })
    .join("");
}

async function loadHeaderExtensions(force = false) {
  try {
    const data = await api(`/api/extensions${force ? "?refresh=1" : ""}`);
    state.movieProviderUrl = data.provider_url || state.movieProviderUrl || "";
    state.movieScrapers = (data.extensions || []).filter((e) => e.installed);
    renderHeaderExtMenu();
  } catch {}
}

async function selectHeaderExtension(value) {
  closeHeaderExtMenu();
  const ext = (state.movieScrapers || []).find((e) => e.value === value);
  if (!ext) return;
  state.settings.selected_extension = value;
  state.selectedScraper = ext;
  state.selectedCategory = null;
  state.moviePage = 1;
  state.homeActiveRowIdx = 0;
  renderHeaderExtMenu();
  clearClientContentCache();
  await api("/api/settings", { method: "POST", body: JSON.stringify({ selected_extension: value }) }).catch(() => {});
  if (state.currentTab === "movies") loadMoviesTab(true);
  else if (state.currentTab === "home") loadHome(true);
  else navigate("movies");
}

document.addEventListener("click", (e) => {
  const wrap = document.getElementById("navExtWrap");
  if (wrap && !wrap.contains(e.target)) closeHeaderExtMenu();
});

async function loadHome(force = false) {
  const videosEl = document.getElementById("homeMyVideos");
  const vodEl = document.getElementById("homeVodRows");
  const liveEl = document.getElementById("homeLiveChannels");

  if (force || !uiCache.homeVod || (Date.now() - uiCache.homeVodAt >= UI_CACHE_TTL_MS)) {
    vodEl.innerHTML = `<div class="poster-grid poster-grid-portal">${'<div class="skeleton-card"></div>'.repeat(6)}</div>`;
  }

  // 0. Dashboard stats, Continue Watching, and Favorite Channels
  try {
    const [stats, histData, favData] = await Promise.all([api("/api/stats"), api("/api/history"), api("/api/favorites")]);
    state.favoriteUrls = new Set((favData.favorites || []).map((f) => f.url));
    document.getElementById("homeStats").innerHTML = `
      <div class="stat-card"><div class="stat-value">${stats.favorites}</div><div class="stat-label">Favorite Channels</div></div>
      <div class="stat-card stat-card-link" role="button" tabindex="0" onclick="navigate('history')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();navigate('history');}"><div class="stat-value">${stats.history}</div><div class="stat-label">Watched Titles</div></div>
      <div class="stat-card stat-card-link" role="button" tabindex="0" onclick="navigate('history')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();navigate('history');}"><div class="stat-value">${stats.bookmarks}</div><div class="stat-label">Bookmarks</div></div>`;

    const cwEl = document.getElementById("homeContinueWatching");
    const cwItems = (histData.history || []).slice(0, 6);
    cwEl.innerHTML = cwItems.length
      ? `<div class="search-provider-head-bar" style="margin-top:4px;">
          <h2 class="sub-heading" style="margin:0;cursor:pointer;" onclick="navigate('history')">Continue Watching</h2>
          <button type="button" class="search-view-all-btn" onclick="navigate('history')">
            <span>History</span>
            <span class="search-provider-arrow" aria-hidden="true"><svg class="svg-icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span>
          </button>
        </div><div class="history-grid">${cwItems.map(renderHistoryCard).join("")}</div>`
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
      const selExt = state.settings?.selected_extension || "";
      data = await api(`/api/movies/home${selExt ? `?scraper=${encodeURIComponent(selExt)}` : ""}`);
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

let _autoLoadObserver = null;
function _syncAutoLoadMoreObservers() {
  if (typeof IntersectionObserver !== "function") return;
  if (!_autoLoadObserver) {
    _autoLoadObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target.id === "homeLoadMoreBtn" && state.currentTab === "home") {
            loadMoreHomeVod();
          } else if (entry.target.id === "movieLoadMoreBar" && state.currentTab === "movies") {
            loadMoreMovies();
          }
        }
      },
      { rootMargin: "320px 0px" }
    );
  }
  _autoLoadObserver.disconnect();
  const homeBtn = document.getElementById("homeLoadMoreBtn");
  if (homeBtn && !homeBtn.disabled) _autoLoadObserver.observe(homeBtn);
  const movieBar = document.getElementById("movieLoadMoreBar");
  if (movieBar && movieBar.style.display !== "none") _autoLoadObserver.observe(movieBar);
}

function renderHomeVodGrid(data) {
  const vodEl = document.getElementById("homeVodRows");
  if (!vodEl || !data || !data.rows || !data.rows.length) return;
  const activeIdx = Math.min(state.homeActiveRowIdx || 0, data.rows.length - 1);
  const row = data.rows[activeIdx];
  const exhausted = Boolean(state.homeRowExhausted[activeIdx]);
  const tabsHtml = data.rows
    .map((r, i) => `<button class="chip ${i === activeIdx ? "active" : ""}" onclick="selectHomeVodRow(${i})">${escapeHtml(r.title)}</button>`)
    .join("");
  vodEl.innerHTML = `
    <div class="home-vod-header">
      <div class="chip-row" style="margin-bottom:0;padding-bottom:4px;">${tabsHtml}</div>
      ${data.scraper?.display_name ? `<span class="badge">${escapeHtml(data.scraper.display_name)}</span>` : ""}
    </div>
    <div class="poster-grid poster-grid-portal">
      ${(row.items || []).map((m, idx) => renderPosterCard(m, data.provider_url, data.scraper?.value || "", { categoryTitle: row.title || "", sourceView: "home", index: idx })).join("")}
    </div>
    ${exhausted ? "" : `<div class="center-bar"><button class="ghost-btn" id="homeLoadMoreBtn" onclick="loadMoreHomeVod()">Load More</button></div>`}`;
  _syncAutoLoadMoreObservers();
}

async function loadMoreHomeVod() {
  if (state._loadingHomeMore) return;
  const data = uiCache.homeVod;
  if (!data || !data.rows || !data.rows.length) return;
  const activeIdx = Math.min(state.homeActiveRowIdx || 0, data.rows.length - 1);
  if (state.homeRowExhausted[activeIdx]) return;
  const row = data.rows[activeIdx];
  const nextPage = (state.homeRowPages[activeIdx] || 1) + 1;
  const btn = document.getElementById("homeLoadMoreBtn");
  state._loadingHomeMore = true;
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
    const existing = new Set((row.items || []).map((x) => x.link));
    let added = 0;
    newItems.forEach((it) => {
      if (!existing.has(it.link)) {
        existing.add(it.link);
        row.items.push(it);
        added++;
      }
    });
    if (added > 0) {
      state.homeRowPages[activeIdx] = nextPage;
      state._loadingHomeMore = false;
      renderHomeVodGrid(data);
    } else {
      state.homeRowExhausted[activeIdx] = true;
      state._loadingHomeMore = false;
      renderHomeVodGrid(data);
    }
  } catch (err) {
    showToast(`Failed to load more: ${err.message}`);
    if (btn) { btn.disabled = false; btn.textContent = "Load More"; }
  } finally {
    state._loadingHomeMore = false;
  }
}

function formatPosterCardTitle(raw) {
  const cleaned = cleanText(raw || "").trim();
  if (!cleaned) return "Untitled";
  let shortTitle = cleaned
    .replace(/^(download|watch\s+online|watch)\s+/i, "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(DS4K|4K\s*UHD|4K|2160p|1080p|720p|480p|360p|WEB-?DL|WEBRip|HDRip|HQ-?HDTC|HDTC|HDCAM|CAMRip|Pre-?DVD|BluRay|BDRip|DVDRip|x264|x265|HEVC|10bit|ESub|ESubs|Dual\s*Audio|Multi\s*Audio|Full\s*Movie|Hindi\s*Dubbed|Hindi|Tamil|Telugu|Malayalam|Kannada|Marathi|Punjabi|Bengali|English|Uncut|Extended|Org|NF|AMZN|\|.*$).*$/i, "")
    .replace(/\(\s*(19|20)\d{2}\s*\)\s*$/, "")
    .replace(/[\s•–—|:,-]+$/, "")
    .replace(/\(\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return shortTitle || cleaned;
}

function resolvePosterCardBadge(m, ctx = {}) {
  const explicit = cleanText(m?.badge || m?.tag || "").trim();
  if (explicit) return explicit;

  const rawTitle = cleanText(m?.title || "");
  const catTitle = cleanText(ctx?.categoryTitle || "").trim();
  const sourceView = String(ctx?.sourceView || "").toLowerCase();

  const isRecentCat = /\b(latest|recent|new(\s+(release|added|arrival|movie|upload))?|just\s+added|fresh)\b/i.test(catTitle);
  const isTrendingCat = /\b(trending|popular|top\s*\d*|hot|featured|must\s*watch)\b/i.test(catTitle);
  const isUpcomingCat = /\b(upcoming|coming\s+soon)\b/i.test(catTitle);

  if (/\b(s0?\d+\s*e0?\d+|ep(isode)?\s*\d+)\b/i.test(rawTitle)) return "New Episode";
  if (/\b(season\s*\d+|s0?\d+)\b/i.test(rawTitle)) return "New Season";
  if (/\b(4k|2160p|uhd|ds4k)\b/i.test(rawTitle)) return "4K UHD";

  if (isRecentCat) return "Recently added";
  if (isTrendingCat) return "Trending";
  if (isUpcomingCat) return "Coming soon";

  if (/\b(web\s*series|tv\s*series|series|k-?drama|anime)\b/i.test(rawTitle) || /\b(series|tv\s*show|k-?drama|anime)\b/i.test(catTitle)) {
    return "Web Series";
  }
  if (/\b(1080p|bluray|bdrip|remux)\b/i.test(rawTitle)) return "1080p HD";
  if (/\b(dual\s*audio|multi\s*audio)\b/i.test(rawTitle)) return "Dual Audio";
  if (/\b(web-?dl|webrip)\b/i.test(rawTitle)) return "WEB-DL";
  if (/\b(hq-?hdtc|hdtc|hdcam|camrip|pre-?dvd)\b/i.test(rawTitle)) return "Pre-DVD";
  if (/\b(720p|hdrip)\b/i.test(rawTitle)) return "HD";

  if (sourceView === "bookmarks") return "Saved";
  if (sourceView === "home") return "Recently added";
  if (sourceView === "movies" || sourceView === "search") {
    const cleanCat = catTitle.replace(/^[^a-zA-Z0-9]+/, "").trim();
    if (cleanCat && cleanCat.length <= 16) return cleanCat;
    return "Recently added";
  }
  return "";
}

function renderPosterCard(m, providerUrl, scraperValue, ctx = {}) {
  const rawTitle = cleanText(m.title || "Untitled");
  const displayTitle = formatPosterCardTitle(rawTitle);
  const badge = resolvePosterCardBadge(m, ctx);
  const initial = (displayTitle.trim()[0] || "M").toUpperCase();
  const imgUrl = (m.image || "").trim();
  const payload = safeJsonAttr({
    title: m.title || "Untitled",
    image: imgUrl,
    link: m.link || "",
    providerUrl,
    scraperValue,
  });
  return `<div class="poster-card" role="button" tabindex="0" aria-label="${escapeHtml(displayTitle)}" onclick='openMovieDetail(${payload})' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();openMovieDetail(${payload});}'>
    <div class="poster-media">
      <div class="poster-fallback" aria-hidden="true">${escapeHtml(initial)}</div>
      ${imgUrl ? `<img class="poster-img" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(displayTitle)}" onerror="this.remove()" />` : ""}
      <div class="poster-scrim" aria-hidden="true"></div>
      <div class="poster-hover-play" aria-hidden="true">${ICON_PLAY}</div>
      ${badge ? `<div class="poster-badge">${escapeHtml(badge)}</div>` : ""}
    </div>
    <div class="poster-title" title="${escapeHtml(rawTitle)}">${escapeHtml(displayTitle)}</div>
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
      grid.innerHTML = `<div class="empty-state">No extensions installed. Open Extensions to install scrapers.</div>`;
      return;
    }

    const preferredVal = state.selectedScraper?.value || state.settings?.selected_extension || "";
    const preferred = installed.find((s) => s.value === preferredVal);
    state.selectedScraper = preferred || installed[0];
    renderHeaderExtMenu();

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
  if (state.selectedScraper) {
    state.settings.selected_extension = state.selectedScraper.value;
    api("/api/settings", { method: "POST", body: JSON.stringify({ selected_extension: state.selectedScraper.value }) }).catch(() => {});
    renderHeaderExtMenu();
  }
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
  const moreBtn = moreBar?.querySelector("button");
  if (!append) grid.innerHTML = '<div class="skeleton-card"></div>'.repeat(10);
  else {
    if (state._loadingMoviesMore) return;
    state._loadingMoviesMore = true;
    if (moreBtn) { moreBtn.disabled = true; moreBtn.textContent = "Loading..."; }
  }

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
    const catTitle = state.selectedCategory?.title || "";
    const html = (data.items || [])
      .map((m, idx) => renderPosterCard(m, state.movieProviderUrl, state.selectedScraper.value, { categoryTitle: catTitle, sourceView: "movies", index: idx }))
      .join("");
    if (append) grid.insertAdjacentHTML("beforeend", html);
    else grid.innerHTML = html || `<div class="empty-state">No titles found in this category.</div>`;
    state.moviePage = page;
    moreBar.style.display = (data.items || []).length >= 10 ? "block" : "none";
  } catch (err) {
    if (!append) grid.innerHTML = `<div class="empty-state">Failed to load movies: ${escapeHtml(err.message)}</div>`;
  } finally {
    if (append) {
      state._loadingMoviesMore = false;
      if (moreBtn) { moreBtn.disabled = false; moreBtn.textContent = "Load More"; }
    }
    _syncAutoLoadMoreObservers();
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
      (data.items || []).map((m, idx) => renderPosterCard(m, state.movieProviderUrl, state.selectedScraper.value, { categoryTitle: "", sourceView: "search", index: idx })).join("") ||
      `<div class="empty-state">No results for "${escapeHtml(q)}".</div>`;
    document.getElementById("movieLoadMoreBar").style.display = "none";
  } catch (err) {
    grid.innerHTML = `<div class="empty-state">Search error: ${escapeHtml(err.message)}</div>`;
  }
}

