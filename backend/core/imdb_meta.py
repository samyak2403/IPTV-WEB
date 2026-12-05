import json as _json
import re
import time
import urllib.parse
import requests

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_imdb_cache: dict[str, tuple[dict, float]] = {}
IMDB_TTL = 24 * 3600.0


def _clean_title_for_search(title: str) -> str:
    t = re.sub(r"\(\d{4}\)", " ", title or "")
    t = re.sub(r"\b(1080p|720p|480p|2160p|4k|web-dl|hdrip|bluray|hindi|english|dual audio|season\s*\d+|s\d+).*$", "", t, flags=re.I)
    t = re.sub(r"[\[\]|_•–—]+", " ", t)
    return " ".join(t.split()).strip()


def _extract_yt_id(val: str) -> str:
    s = str(val or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", s):
        return s
    m = re.search(r"(?:v=|youtu\.be/|embed/)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else ""


def _fetch_cinemeta_by_id(imdb_id: str, media_type: str = "movie") -> dict:
    primary = "series" if str(media_type or "").lower() == "series" else "movie"
    alt = "movie" if primary == "series" else "series"
    for kind in (primary, alt):
        try:
            url = f"https://v3-cinemeta.strem.io/meta/{kind}/{urllib.parse.quote(imdb_id)}.json"
            r = requests.get(url, headers={"User-Agent": CHROME_UA}, timeout=3.5)
            if r.ok:
                meta = (r.json() or {}).get("meta")
                if isinstance(meta, dict) and (meta.get("imdbRating") or meta.get("name")):
                    return meta
        except Exception:
            continue
    return {}


def _search_cinemeta_by_title(title: str, media_type: str = "movie") -> dict:
    clean = _clean_title_for_search(title)
    if len(clean) < 2:
        return {}
    primary = "series" if str(media_type or "").lower() == "series" else "movie"
    alt = "movie" if primary == "series" else "series"
    for kind in (primary, alt):
        try:
            url = f"https://v3-cinemeta.strem.io/catalog/{kind}/top/search={urllib.parse.quote(clean)}.json"
            r = requests.get(url, headers={"User-Agent": CHROME_UA}, timeout=3.5)
            if r.ok:
                metas = (r.json() or {}).get("metas") or []
                if metas and isinstance(metas[0], dict):
                    first = metas[0]
                    cid = first.get("imdb_id") or (first.get("id") if str(first.get("id", "")).startswith("tt") else "")
                    if cid:
                        full = _fetch_cinemeta_by_id(cid, kind)
                        return full or first
                    return first
        except Exception:
            continue
    return {}


def _fetch_imdb_jsonld(imdb_id: str) -> dict:
    """Fallback: read public Schema.org JSON-LD rating/genres/cast/trailer from imdb.com/title/<id>/."""
    try:
        r = requests.get(
            f"https://www.imdb.com/title/{urllib.parse.quote(imdb_id)}/",
            headers={"User-Agent": CHROME_UA, "Accept-Language": "en-US,en;q=0.9"},
            timeout=4.0,
        )
        if not r.ok:
            return {}
        m = re.search(r'<script[^>]+type="application/ld\+json"[^>]*>([\s\S]*?)</script>', r.text, re.I)
        if not m:
            return {}
        ld = _json.loads(m.group(1))
        rating = str((ld.get("aggregateRating") or {}).get("ratingValue") or "").strip()
        genres = ld.get("genre") or []
        if isinstance(genres, str):
            genres = [genres]
        cast = [a.get("name") for a in (ld.get("actor") or []) if isinstance(a, dict) and a.get("name")]
        creators = [c.get("name") for c in (ld.get("creator") or ld.get("director") or []) if isinstance(c, dict) and c.get("name")]
        return {
            "imdb_id": imdb_id,
            "imdbRating": rating,
            "releaseInfo": str(ld.get("datePublished") or "")[:4],
            "genres": genres[:5],
            "cast": cast[:6],
            "director": creators[:3],
            "description": str(ld.get("description") or "").strip(),
        }
    except Exception:
        return {}



_yt_trailer_cache: dict[str, tuple[str, float]] = {}


def search_youtube_trailer(title: str, year: str = "") -> str:
    """Resolve the top official YouTube trailer videoId directly (cached 24h, zero API key)."""
    clean = _clean_title_for_search(title)
    if len(clean) < 2:
        return ""
    # Preserve season number if present in raw title (e.g., "Panchayat Season 5")
    s_m = re.search(r"\b(season\s*\d+)\b", title or "", re.I)
    season_part = f" {s_m.group(1)}" if s_m and s_m.group(1).lower() not in clean.lower() else ""
    yr_part = f" {year[:4]}" if year and re.match(r"^\d{4}", str(year)) and year[:4] not in clean else ""
    query = f"{clean}{season_part}{yr_part} official trailer".strip()

    ck = query.lower()
    hit = _yt_trailer_cache.get(ck)
    if hit and (time.time() - hit[1]) < IMDB_TTL:
        return hit[0]

    try:
        url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}"
        r = requests.get(
            url,
            headers={
                "User-Agent": CHROME_UA,
                "Accept-Language": "en-US,en;q=0.9",
                "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+667",
            },
            timeout=5.0,
        )
        if r.ok:
            # Prefer videoRenderer videoIds from ytInitialData
            ids = re.findall(r'"videoRenderer"\s*:\s*\{\s*"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', r.text)
            if not ids:
                ids = re.findall(r'"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', r.text)
            if ids:
                vid = ids[0]
                _yt_trailer_cache[ck] = (vid, time.time())
                return vid
    except Exception:
        pass
    return ""


def _fetch_imdb_mediaindex_stills(imdb_id: str, limit: int = 8) -> list[str]:
    """Fetch official high-res stills from public IMDb mediaindex page."""
    if not imdb_id:
        return []
    try:
        r = requests.get(
            f"https://www.imdb.com/title/{urllib.parse.quote(imdb_id)}/mediaindex/",
            headers={"User-Agent": CHROME_UA, "Accept-Language": "en-US,en;q=0.9"},
            timeout=4.0,
        )
        if not r.ok:
            return []
        # Extract unique Amazon/IMDb media image base paths and normalize to clean widescreen size
        raw_urls = re.findall(r'https://m\.media-amazon\.com/images/M/[A-Za-z0-9@._,-]+\.(?:jpg|jpeg|webp)', r.text)
        seen_keys = set()
        out = []
        for u in raw_urls:
            # Strip IMDb resize suffix (_V1_....jpg) to deduplicate & request crisp 900px width
            base = re.sub(r"_V1_.*$", "", u)
            if base in seen_keys:
                continue
            seen_keys.add(base)
            out.append(f"{base}_V1_FMjpg_UX900_.jpg")
            if len(out) >= limit:
                break
        return out
    except Exception:
        return []


def _youtube_scene_stills(video_id: str) -> list[str]:
    if not video_id:
        return []
    return [
        f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        f"https://i.ytimg.com/vi/{video_id}/1.jpg",
        f"https://i.ytimg.com/vi/{video_id}/2.jpg",
        f"https://i.ytimg.com/vi/{video_id}/3.jpg",
    ]

def fetch_imdb_info(imdb_id: str = "", title: str = "", media_type: str = "movie") -> dict:
    imdb_clean = ""
    m = re.search(r"(tt\d{6,10})", str(imdb_id or ""), re.I)
    if m:
        imdb_clean = m.group(1).lower()

    cache_key = f"id::{imdb_clean}" if imdb_clean else f"q::{_clean_title_for_search(title).lower()}::{media_type}"
    cached = _imdb_cache.get(cache_key)
    if cached and (time.time() - cached[1]) < IMDB_TTL:
        return cached[0]

    raw = _fetch_cinemeta_by_id(imdb_clean, media_type) if imdb_clean else _search_cinemeta_by_title(title, media_type)
    if (not raw or not raw.get("imdbRating")) and imdb_clean:
        ld_raw = _fetch_imdb_jsonld(imdb_clean)
        if ld_raw:
            raw = {**ld_raw, **{k: v for k, v in (raw or {}).items() if v}}
    if not raw:
        return {}

    rating = str(raw.get("imdbRating") or "").strip()
    if rating.lower() in ("n/a", "none", "0", "0.0"):
        rating = ""

    # Official YouTube Trailer ID from Cinemeta trailers/trailerStreams
    trailer_id = ""
    for tr in (raw.get("trailers") or []):
        if isinstance(tr, dict):
            yt = _extract_yt_id(tr.get("source") or tr.get("ytId") or "")
            if yt:
                trailer_id = yt
                break
    if not trailer_id:
        for tr in (raw.get("trailerStreams") or []):
            if isinstance(tr, dict):
                yt = _extract_yt_id(tr.get("ytId") or "")
                if yt:
                    trailer_id = yt
                    break

    # Official stills & episode metadata from Cinemeta videos
    stills = []
    bg = str(raw.get("background") or "").strip()
    if bg:
        stills.append(bg)
    episode_meta = {}
    videos = raw.get("videos") or []
    if isinstance(videos, list) and videos:
        for v in videos:
            if not isinstance(v, dict):
                continue
            thumb = str(v.get("thumbnail") or "").strip()
            if thumb and thumb not in stills and len(stills) < 9:
                stills.append(thumb)
            ep_num = v.get("episode") or v.get("number")
            season_num = v.get("season")
            if ep_num is not None:
                key = f"s{season_num}e{ep_num}" if season_num is not None else f"e{ep_num}"
                ep_info = {
                    "title": str(v.get("name") or v.get("title") or "").strip(),
                    "overview": str(v.get("overview") or v.get("description") or "").strip(),
                    "thumbnail": thumb,
                    "season": season_num,
                    "episode": ep_num,
                }
                episode_meta[key] = ep_info
                episode_meta.setdefault(f"e{ep_num}", ep_info)

    if len(stills) < 6 and imdb_clean:
        for s in _fetch_imdb_mediaindex_stills(imdb_clean, limit=8):
            if s not in stills and len(stills) < 8:
                stills.append(s)

    info = {
        "imdbId": raw.get("imdb_id") or raw.get("id") or imdb_clean,
        "imdbRating": rating,
        "year": str(raw.get("releaseInfo") or raw.get("year") or "").strip(),
        "runtime": str(raw.get("runtime") or "").strip(),
        "genres": [str(g) for g in (raw.get("genres") or raw.get("genre") or [])[:5] if g],
        "cast": [str(c) for c in (raw.get("cast") or [])[:6] if c],
        "director": [str(d) for d in (raw.get("director") or raw.get("writer") or [])[:3] if d],
        "background": bg,
        "synopsis": str(raw.get("description") or "").strip(),
        "trailerId": trailer_id,
        "screenshots": stills[:8],
        "episodeMeta": episode_meta,
    }
    _imdb_cache[cache_key] = (info, time.time())
    return info


def enrich_meta(meta: dict, fallback_title: str = "") -> dict:
    if not isinstance(meta, dict):
        return {}
    out = dict(meta)
    try:
        info = fetch_imdb_info(
            imdb_id=out.get("imdbId") or "",
            title=out.get("title") or fallback_title,
            media_type=out.get("type") or "movie",
        )
        if info:
            for field in ("imdbRating", "imdbId", "year", "runtime", "genres", "cast", "director", "background", "synopsis", "trailerId", "episodeMeta"):
                if info.get(field) and not out.get(field):
                    out[field] = info[field]
            # Merge any provider screenshots with official stills
            existing_shots = [s for s in (out.get("screenshots") or []) if isinstance(s, str) and s.startswith(("http://", "https://"))]
            for s in info.get("screenshots") or []:
                if s not in existing_shots:
                    existing_shots.append(s)
            if existing_shots:
                out["screenshots"] = existing_shots[:8]
        if not out.get("trailerId"):
            yt_vid = search_youtube_trailer(out.get("title") or fallback_title, out.get("year") or "")
            if yt_vid:
                out["trailerId"] = yt_vid
        cur_shots = list(out.get("screenshots") or [])
        if len(cur_shots) < 4 and out.get("trailerId"):
            for yt_s in _youtube_scene_stills(out["trailerId"]):
                if yt_s not in cur_shots and len(cur_shots) < 8:
                    cur_shots.append(yt_s)
            out["screenshots"] = cur_shots
    except Exception:
        pass
    return out
