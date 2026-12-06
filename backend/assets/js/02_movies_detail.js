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
  if (state.currentTab && state.currentTab !== "detail") {
    state.detailBackTab = state.currentTab;
  }
  state.currentDetail = { ...item, meta: null };
  try {
    sessionStorage.setItem("iptvmine_last_detail", JSON.stringify({
      title: item.title || "",
      image: item.image || "",
      link: item.link || "",
      imdbId: item.imdbId || "",
      type: item.type || "",
      year: item.year || "",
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
  renderReleaseCountdown("", "");
  const galWrap = document.getElementById("detailGalleryWrap");
  const galGrid = document.getElementById("detailGalleryGrid");
  if (galWrap && galGrid) {
    galWrap.style.display = "block";
    galGrid.innerHTML = `<span class="skel skel-thumb"></span><span class="skel skel-thumb"></span><span class="skel skel-thumb"></span><span class="skel skel-thumb"></span>`;
  }
  const castWrap = document.getElementById("detailCastWrap");
  const castGrid = document.getElementById("detailCastGrid");
  if (castWrap && castGrid) {
    castWrap.style.display = "none";
    castGrid.innerHTML = "";
  }
  const crewWrap = document.getElementById("detailCrewWrap");
  const crewGrid = document.getElementById("detailCrewGrid");
  if (crewWrap && crewGrid) {
    crewWrap.style.display = "none";
    crewGrid.innerHTML = "";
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
    let resolvedItem = { ...item };
    let meta = null;
    if (!resolvedItem.providerUrl || !resolvedItem.scraperValue) {
      const cp = new URLSearchParams({
        title: cleanText(resolvedItem.title || ""),
        imdb_id: resolvedItem.imdbId || "",
        type: resolvedItem.type || "movie",
        year: resolvedItem.year || "",
      });
      const cd = await api(`/api/movies/credit-detail?${cp.toString()}`);
      if (detailSeq !== _detailReqSeq) return;
      if (cd?.match && cd.match.link && cd.match.providerUrl && cd.match.scraperValue) {
        resolvedItem = { ...resolvedItem, ...cd.match };
        state.currentDetail = { ...resolvedItem, meta: null };
        syncDetailBookmarkButton(resolvedItem.link);
      } else {
        meta = cd?.meta || {};
      }
    }
    if (!meta) {
      const params = new URLSearchParams({
        provider_url: resolvedItem.providerUrl,
        scraper: resolvedItem.scraperValue,
        link: resolvedItem.link,
        title: cleanText(resolvedItem.title || ""),
      });
      if (forceRefresh) params.set("refresh", "1");
      const metaKey = `${resolvedItem.providerUrl}::${resolvedItem.scraperValue}::${resolvedItem.link}`;
      const metaHit = !forceRefresh ? uiCache.meta.get(metaKey) : null;
      const resp = (metaHit && Date.now() - metaHit.at < UI_CACHE_TTL_MS)
        ? { meta: metaHit.data }
        : await api(`/api/movies/meta?${params.toString()}`).then((d) => {
            if (d?.meta && (d.meta.title || (d.meta.linkList && d.meta.linkList.length))) {
              uiCache.meta.set(metaKey, { data: d.meta, at: Date.now() });
            }
            return d;
          });
      meta = resp?.meta || {};
    }
    if (detailSeq !== _detailReqSeq) return;
    item = resolvedItem;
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
    renderReleaseCountdown(meta.releaseDate || "", meta.type || "");
    renderDetailCast(meta.castDetails || [], meta.cast || []);
    renderDetailCrew(meta.crewDetails || [], meta.director || []);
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
  navigate(state.detailBackTab || state.previousTab || "home", true);
}

function closeDetailModal() {
  if (state.currentTab === "detail") goBackFromDetail();
}

function refreshCurrentDetail() {
  if (!state.currentDetail) return;
  openMovieDetail(state.currentDetail, true);
}

function closeDownloadBox() {
  const box = document.getElementById("downloadModal");
  if (box) box.style.display = "none";
}
let _releaseCountdownTimer = null;
function renderReleaseCountdown(releaseDateStr, mediaType = "movie") {
  clearInterval(_releaseCountdownTimer);
  _releaseCountdownTimer = null;
  const box = document.getElementById("detailReleaseCountdown");
  if (!box) return;
  const raw = String(releaseDateStr || "").trim();
  if (!raw) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00Z` : raw;
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs) || targetMs <= Date.now()) {
    box.style.display = "none";
    box.innerHTML = "";
    return;
  }
  const label = String(mediaType || "").toLowerCase() === "series" ? "Series Releases in" : "Movies Releases in";
  const dateLabel = new Date(targetMs).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

  const tick = () => {
    const diffSec = Math.floor((targetMs - Date.now()) / 1000);
    if (diffSec <= 0) {
      clearInterval(_releaseCountdownTimer);
      _releaseCountdownTimer = null;
      box.style.display = "none";
      box.innerHTML = "";
      return;
    }
    const days = Math.floor(diffSec / 86400);
    const hrs = Math.floor((diffSec % 86400) / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    box.innerHTML = `
      <div class="release-countdown-head">
        <span class="release-countdown-label">${escapeHtml(label)}</span>
        <span class="badge" style="margin-left:0;">${escapeHtml(dateLabel)}</span>
      </div>
      <div class="release-countdown-timer" aria-live="off">
        <div class="rc-unit"><span class="rc-num">${pad2(days)}</span><span class="rc-lbl">Days</span></div>
        <span class="rc-sep">:</span>
        <div class="rc-unit"><span class="rc-num">${pad2(hrs)}</span><span class="rc-lbl">Hrs</span></div>
        <span class="rc-sep">:</span>
        <div class="rc-unit"><span class="rc-num">${pad2(mins)}</span><span class="rc-lbl">Min</span></div>
        <span class="rc-sep">:</span>
        <div class="rc-unit"><span class="rc-num">${pad2(secs)}</span><span class="rc-lbl">Sec</span></div>
      </div>`;
  };

  box.style.display = "flex";
  tick();
  _releaseCountdownTimer = setInterval(tick, 1000);
}

function _renderPeopleGrid(wrapId, gridId, countId, list, fallbackNames = [], fallbackRole = "") {
  const wrap = document.getElementById(wrapId);
  const grid = document.getElementById(gridId);
  const countEl = document.getElementById(countId);
  if (!wrap || !grid) return;
  let items = Array.isArray(list) ? list.filter((c) => c && c.name) : [];
  if (!items.length && Array.isArray(fallbackNames) && fallbackNames.length) {
    items = fallbackNames.filter(Boolean).map((name) => ({ name: String(name), character: fallbackRole, image: "" }));
  }
  if (!items.length) {
    wrap.style.display = "none";
    grid.innerHTML = "";
    return;
  }
  if (countEl) countEl.textContent = String(items.length);
  wrap.style.display = "block";
  grid.innerHTML = items
    .map((c) => {
      const name = cleanText(c.name || "");
      const role = cleanText(c.character || "");
      const img = (c.image || "").trim();
      const words = name.split(/\s+/).filter(Boolean);
      const initials = (words.length >= 2 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toUpperCase();
      const payload = safeJsonAttr({ name, role: role || "", image: img || "" });
      return `<div class="cast-card" role="button" tabindex="0" aria-label="${escapeHtml(name)}" onclick='openPersonPage(${payload})' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();openPersonPage(${payload});}'>
        <div class="cast-photo-wrap">
          <div class="cast-fallback" aria-hidden="true">${escapeHtml(initials)}</div>
          ${img ? `<img class="cast-photo" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(img)}" alt="${escapeHtml(name)}" onerror="this.remove()" />` : ""}
        </div>
        <div class="cast-meta">
          <div class="cast-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
          ${role ? `<div class="cast-role" title="${escapeHtml(role)}">${escapeHtml(role)}</div>` : ""}
        </div>
      </div>`;
    })
    .join("");
}

function renderDetailCast(castDetails, fallbackNames = []) {
  _renderPeopleGrid("detailCastWrap", "detailCastGrid", "detailCastCount", castDetails, fallbackNames, "");
}

function renderDetailCrew(crewDetails, fallbackDirectors = []) {
  _renderPeopleGrid("detailCrewWrap", "detailCrewGrid", "detailCrewCount", crewDetails, fallbackDirectors, "Director / Creator");
}

function scrollToCast() {
  const wrap = document.getElementById("detailCastWrap");
  if (wrap && wrap.style.display !== "none") {
    wrap.scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    showToast("No cast information available for this title");
  }
}

function scrollToCrew() {
  const wrap = document.getElementById("detailCrewWrap");
  if (wrap && wrap.style.display !== "none") {
    wrap.scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    showToast("No crew information available for this title");
  }
}

let _personReqSeq = 0;
async function openPersonPage(personOrName, role = "", image = "", pushUrl = true) {
  const info = typeof personOrName === "object" && personOrName ? personOrName : { name: personOrName, role, image };
  const name = cleanText(info.name || "").trim();
  if (!name) return;
  const seq = ++_personReqSeq;
  if (state.currentTab && state.currentTab !== "person") {
    state.personBackTab = state.currentTab;
    state.personDetailSnapshot = state.currentTab === "detail" && state.currentDetail ? { ...state.currentDetail } : null;
  }
  state.currentPerson = { name, role: info.role || "", image: info.image || "" };
  try { sessionStorage.setItem("iptvmine_last_person", JSON.stringify(state.currentPerson)); } catch {}
  navigate("person", pushUrl);
  window.scrollTo(0, 0);

  document.getElementById("personName").textContent = name;
  document.title = `${name} — IPTVMine Pro`;
  const photoEl = document.getElementById("personPhoto");
  if (info.image) { photoEl.style.display = "block"; photoEl.src = info.image; }
  else { photoEl.style.display = "none"; photoEl.removeAttribute("src"); }
  document.getElementById("personBadges").innerHTML = info.role ? `<span class="badge">${escapeHtml(info.role)}</span>` : "";
  document.getElementById("personBio").innerHTML = `<span class="skel skel-line"></span><span class="skel skel-line short"></span>`;
  document.getElementById("personCreditsCount").textContent = "0";
  document.getElementById("personCreditsGrid").innerHTML = '<div class="skeleton-card"></div>'.repeat(8);

  try {
    const params = new URLSearchParams({ name, role: info.role || "" });
    const { person } = await api(`/api/movies/person?${params.toString()}`);
    if (seq !== _personReqSeq) return;
    const p = person || {};
    const finalName = cleanText(p.name || name);
    document.getElementById("personName").textContent = finalName;
    document.title = `${finalName} — IPTVMine Pro`;
    const finalImg = p.image || info.image || "";
    if (finalImg) { photoEl.style.display = "block"; photoEl.src = finalImg; }
    document.getElementById("personBadges").innerHTML = [
      p.subtitle ? `<span class="badge">${escapeHtml(p.subtitle)}</span>` : "",
      p.born ? `<span class="badge">Born: ${escapeHtml(p.born)}</span>` : "",
      p.birthPlace ? `<span class="badge">${escapeHtml(p.birthPlace)}</span>` : "",
      p.imdbId ? `<span class="badge">${escapeHtml(p.imdbId)}</span>` : "",
    ].join("");
    document.getElementById("personBio").textContent = cleanText(p.bio || "No biography available.");

    const credits = p.credits || [];
    document.getElementById("personCreditsCount").textContent = String(credits.length);
    const grid = document.getElementById("personCreditsGrid");
    if (!credits.length) {
      grid.innerHTML = `<div class="empty-state">No movies or TV shows found for ${escapeHtml(finalName)}.</div>`;
      return;
    }
    grid.innerHTML = credits
      .map((c) => {
        const title = cleanText(c.title || "Untitled");
        const initial = (title.trim()[0] || "M").toUpperCase();
        const badge = [c.year, c.role || (c.type === "series" ? "Series" : "Movie")].filter(Boolean).join(" • ");
        const creditPayload = safeJsonAttr({
          title,
          image: c.poster || "",
          imdbId: c.imdbId || "",
          type: c.type || "movie",
          year: c.year || "",
          link: c.imdbId ? `imdb:${c.imdbId}` : `title:${title}`,
          providerUrl: "",
          scraperValue: "",
        });
        return `<div class="poster-card" role="button" tabindex="0" aria-label="${escapeHtml(title)}" onclick='openMovieDetail(${creditPayload})' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();openMovieDetail(${creditPayload});}'>
          <div class="poster-media">
            <div class="poster-fallback" aria-hidden="true">${escapeHtml(initial)}</div>
            ${c.poster ? `<img class="poster-img" loading="lazy" referrerpolicy="no-referrer" src="${escapeHtml(c.poster)}" alt="${escapeHtml(title)}" onerror="this.remove()" />` : ""}
            <div class="poster-scrim" aria-hidden="true"></div>
            <div class="poster-hover-play" aria-hidden="true">${ICON_PLAY}</div>
            ${badge ? `<div class="poster-badge">${escapeHtml(badge)}</div>` : ""}
          </div>
          <div class="poster-title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
        </div>`;
      })
      .join("");
  } catch (err) {
    if (seq !== _personReqSeq) return;
    document.getElementById("personBio").textContent = `Could not load profile: ${err.message}`;
    document.getElementById("personCreditsGrid").innerHTML = "";
  }
}

function goBackFromPerson() {
  if (state.personBackTab === "detail" && state.personDetailSnapshot && state.personDetailSnapshot.link) {
    openMovieDetail(state.personDetailSnapshot, false);
    return;
  }
  navigate(state.personBackTab || state.previousTab || "home", true);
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
      <div class="episode-row-left" role="button" tabindex="0" onclick='state.episodeIndex=${ep.idx}; resolveDirectLink(${safeJsonAttr(ep.link)}, ${safeJsonAttr(ep.fullTitle)}, ${safeJsonAttr(ep.type)})' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();state.episodeIndex=${ep.idx};resolveDirectLink(${safeJsonAttr(ep.link)}, ${safeJsonAttr(ep.fullTitle)}, ${safeJsonAttr(ep.type)});}'>
        <div class="episode-thumb-box">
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

function _buildDownloadHref(link, title, headers = {}) {
  const raw = String(link || "").trim();
  if (raw.startsWith("/api/zip/stream")) {
    const u = new URL(raw, window.location.origin);
    u.searchParams.delete("transcode");
    u.searchParams.set("download", "1");
    return `${u.pathname}${u.search}`;
  }
  if (raw.startsWith("/api/proxy")) {
    try {
      const u = new URL(raw, window.location.origin);
      const target = u.searchParams.get("url");
      if (target) {
        let hdrs = headers || {};
        const rawHdrs = u.searchParams.get("headers");
        if (rawHdrs) {
          try { hdrs = JSON.parse(rawHdrs); } catch {}
        }
        return downloadUrl(target, title, hdrs);
      }
    } catch {}
  }
  return downloadUrl(raw, title, headers || {});
}

function _renderDownloadMirrors(title, streams) {
  const list = document.getElementById("detailDownloadList");
  if (!list) return;
  document.getElementById("detailDownloadTitle").textContent = `Download: ${cleanText(title)}`;
  if (!streams || !streams.length) {
    list.innerHTML = `<div class="empty-state">No downloadable mirrors found for this source.</div>`;
    return;
  }
  list.innerHTML = streams
    .map((s, idx) => {
      const isHls = (s.link || "").toLowerCase().includes(".m3u8") || (s.type || "").toLowerCase() === "m3u8";
      const fname = `${cleanText(title)}${s.quality ? " " + s.quality : ""}`.trim();
      const dlHref = _buildDownloadHref(s.link, fname, s.headers || {});
      return `<div class="list-row">
        <div class="row-info">
          <div class="row-title">${escapeHtml(s.server || `Mirror ${idx + 1}`)} ${s.quality ? `<span class="badge">${escapeHtml(s.quality)}</span>` : ""} ${isHls ? `<span class="badge">HLS</span>` : ""}</div>
          <div class="row-sub" style="word-break:break-all;">${escapeHtml((s.link || "").slice(0, 90))}${(s.link || "").length > 90 ? "..." : ""}</div>
        </div>
        <div class="row-actions">
          <button class="ghost-btn" onclick='navigator.clipboard?.writeText(${safeJsonAttr(s.link)}).then(() => showToast("Link copied!"))'>Copy URL</button>
          <a class="primary-btn" style="text-decoration:none;" href="${escapeHtml(dlHref)}" download onclick='showToast("Starting download...")'>${ICON_DOWNLOAD}<span>Download</span></a>
        </div>
      </div>`;
    })
    .join("");
}

function _openDownloadDialogLoading(title) {
  const modal = document.getElementById("downloadModal");
  const list = document.getElementById("detailDownloadList");
  const titleEl = document.getElementById("detailDownloadTitle");
  if (titleEl) titleEl.textContent = `Download: ${cleanText(title)}`;
  if (list) list.innerHTML = `<div class="empty-state">Fetching download mirrors...</div>`;
  if (modal) modal.style.display = "flex";
}

async function resolveForDownload(link, title, mediaType) {
  _openDownloadDialogLoading(title);
  const list = document.getElementById("detailDownloadList");
  try {
    let streams = [];
    if (String(link || "").startsWith("/api/zip/stream")) {
      streams = [{ server: "ZIP Episode Direct", link, headers: {} }];
    } else if (/\.(mp4|m3u8|webm|mkv)(\?|$)/i.test(link || "")) {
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
      if (!streams.length) {
        if (list) list.innerHTML = `<div class="empty-state">${escapeHtml(res.error || "No downloadable mirrors found for this source.")}</div>`;
        return;
      }
    }
    _renderDownloadMirrors(title, streams);
  } catch (err) {
    if (list) list.innerHTML = `<div class="empty-state">Download error: ${escapeHtml(err.message)}</div>`;
    showToast(`Download error: ${err.message}`);
  }
}

function downloadCurrentStream() {
  if (!state.currentStreamUrl) return showToast("No active stream to download");
  const title = cleanText(state.playerMeta?.title || "video");
  const streams = (state.playerStreams && state.playerStreams.length)
    ? state.playerStreams
    : [{ server: "Current Stream", link: state.currentStreamUrl, headers: {} }];
  const modal = document.getElementById("downloadModal");
  _renderDownloadMirrors(title, streams);
  if (modal) modal.style.display = "flex";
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

