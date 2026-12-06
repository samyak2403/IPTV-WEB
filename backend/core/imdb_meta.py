from concurrent.futures import ThreadPoolExecutor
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
_actor_img_cache: dict[str, tuple[str, float]] = {}
_person_cache: dict[str, tuple[dict, float]] = {}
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
            "released": str(ld.get("datePublished") or "").strip(),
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


def _lookup_imdb_person(name: str) -> tuple[str, str]:
    clean = str(name or "").strip()
    if len(clean) < 2:
        return "", ""
    ck = clean.lower()
    first_ch = re.sub(r"[^a-z0-9]", "", ck)
    prefix = first_ch[0] if first_ch else "a"
    try:
        r = requests.get(
            f"https://v3.sg.media-imdb.com/suggestion/{prefix}/{urllib.parse.quote(clean)}.json",
            headers={"User-Agent": CHROME_UA},
            timeout=2.5,
        )
        if r.ok:
            for item in (r.json() or {}).get("d") or []:
                pid = str(item.get("id", ""))
                if pid.startswith("nm"):
                    img_url = ""
                    if isinstance(item.get("i"), dict) and item["i"].get("imageUrl"):
                        img_url = re.sub(r"_V1_.*\.jpg$", "_V1_FMjpg_UX400_.jpg", str(item["i"]["imageUrl"]))
                    _actor_img_cache[ck] = (img_url, time.time())
                    return pid, img_url
    except Exception:
        pass
    return "", ""


def _fetch_actor_portrait(name: str) -> str:
    clean = str(name or "").strip()
    if len(clean) < 2:
        return ""
    ck = clean.lower()
    hit = _actor_img_cache.get(ck)
    if hit and (time.time() - hit[1]) < IMDB_TTL:
        return hit[0]
    _, img_url = _lookup_imdb_person(clean)
    _actor_img_cache[ck] = (img_url, time.time())
    return img_url


def _fetch_tvmaze_people(imdb_id: str) -> tuple[list[dict], list[dict]]:
    if not imdb_id:
        return [], []
    try:
        r = requests.get(
            f"https://api.tvmaze.com/lookup/shows?imdb={urllib.parse.quote(imdb_id)}",
            headers={"User-Agent": CHROME_UA},
            timeout=3.0,
        )
        if not r.ok:
            return [], []
        show_id = (r.json() or {}).get("id")
        if not show_id:
            return [], []
        rc = requests.get(
            f"https://api.tvmaze.com/shows/{show_id}?embed[]=cast&embed[]=crew",
            headers={"User-Agent": CHROME_UA},
            timeout=3.0,
        )
        if not rc.ok:
            return [], []
        emb = (rc.json() or {}).get("_embedded") or {}
        cast_out, seen_cast = [], set()
        for item in (emb.get("cast") or []):
            person = item.get("person") or {}
            char = item.get("character") or {}
            name = str(person.get("name") or "").strip()
            if not name or name.lower() in seen_cast:
                continue
            seen_cast.add(name.lower())
            img = person.get("image") or {}
            cast_out.append({
                "name": name,
                "character": str(char.get("name") or "").strip(),
                "image": str(img.get("medium") or img.get("original") or "").strip(),
            })
            if len(cast_out) >= 15:
                break

        crew_out, seen_crew = [], {}
        for item in (emb.get("crew") or []):
            person = item.get("person") or {}
            name = str(person.get("name") or "").strip()
            job = str(item.get("type") or "").strip()
            if not name:
                continue
            k = name.lower()
            img = person.get("image") or {}
            pic = str(img.get("medium") or img.get("original") or "").strip()
            if k in seen_crew:
                if job and job not in seen_crew[k]["character"]:
                    seen_crew[k]["character"] = f"{seen_crew[k]['character']}, {job}" if seen_crew[k]["character"] else job
                continue
            entry = {"name": name, "character": job, "image": pic}
            seen_crew[k] = entry
            crew_out.append(entry)
            if len(crew_out) >= 15:
                break
        return cast_out, crew_out
    except Exception:
        return [], []


def _fetch_wikidata_cast(imdb_id: str) -> list[dict]:
    if not imdb_id:
        return []
    query = (
        "SELECT ?actorLabel ?roleLabel ?pic WHERE { "
        f'?film wdt:P345 "{imdb_id}" . '
        "?film p:P161 ?stmt . ?stmt ps:P161 ?actor . "
        "OPTIONAL { ?stmt pq:P453 ?role . } "
        "OPTIONAL { ?actor wdt:P18 ?pic . } "
        'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } '
        "} LIMIT 15"
    )
    try:
        r = requests.get(
            "https://query.wikidata.org/sparql",
            params={"query": query, "format": "json"},
            headers={"User-Agent": "IPTVMinePro/1.0"},
            timeout=3.5,
        )
        if not r.ok:
            return []
        out = []
        seen = set()
        for b in ((r.json() or {}).get("results") or {}).get("bindings") or []:
            name = str((b.get("actorLabel") or {}).get("value") or "").strip()
            if not name or re.fullmatch(r"Q\d+", name) or name.lower() in seen:
                continue
            seen.add(name.lower())
            role = str((b.get("roleLabel") or {}).get("value") or "").strip()
            if re.fullmatch(r"Q\d+", role):
                role = ""
            pic = str((b.get("pic") or {}).get("value") or "").strip()
            if pic.startswith("http://"):
                pic = "https://" + pic[7:]
            out.append({"name": name, "character": role, "image": pic})
        return out
    except Exception:
        return []


def _fetch_wikidata_crew(imdb_id: str) -> list[dict]:
    if not imdb_id:
        return []
    query = (
        "SELECT ?jobLabel ?personLabel ?pic WHERE { "
        f'?film wdt:P345 "{imdb_id}" . '
        "VALUES (?prop ?jobLabel) { "
        '(wdt:P57 "Director") (wdt:P58 "Writer") (wdt:P162 "Producer") '
        '(wdt:P86 "Music Composer") (wdt:P344 "Cinematography") (wdt:P1040 "Editor") '
        "} "
        "?film ?prop ?person . "
        "OPTIONAL { ?person wdt:P18 ?pic . } "
        'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } '
        "} LIMIT 15"
    )
    try:
        r = requests.get(
            "https://query.wikidata.org/sparql",
            params={"query": query, "format": "json"},
            headers={"User-Agent": "IPTVMinePro/1.0"},
            timeout=3.5,
        )
        if not r.ok:
            return []
        out, by_key = [], {}
        for b in ((r.json() or {}).get("results") or {}).get("bindings") or []:
            name = str((b.get("personLabel") or {}).get("value") or "").strip()
            if not name or re.fullmatch(r"Q\d+", name):
                continue
            job = str((b.get("jobLabel") or {}).get("value") or "").strip()
            pic = str((b.get("pic") or {}).get("value") or "").strip()
            if pic.startswith("http://"):
                pic = "https://" + pic[7:]
            k = name.lower()
            if k in by_key:
                if job and job not in by_key[k]["character"]:
                    by_key[k]["character"] = f"{by_key[k]['character']}, {job}" if by_key[k]["character"] else job
                if pic and not by_key[k]["image"]:
                    by_key[k]["image"] = pic
                continue
            entry = {"name": name, "character": job, "image": pic}
            by_key[k] = entry
            out.append(entry)
        return out
    except Exception:
        return []


def _fill_missing_portraits(entries: list[dict]) -> list[dict]:
    entries = entries[:12]
    missing = [e for e in entries if not e.get("image")]
    if missing:
        with ThreadPoolExecutor(max_workers=min(len(missing), 6)) as pool:
            futs = {pool.submit(_fetch_actor_portrait, e["name"]): e for e in missing}
            for fut, entry in futs.items():
                try:
                    pic = fut.result()
                    if pic:
                        entry["image"] = pic
                except Exception:
                    pass
    return entries


def _build_people_details(imdb_id: str, media_type: str, base_names: list[str], directors: list[str], writers: list[str]) -> tuple[list[dict], list[dict]]:
    cast_entries: list[dict] = []
    cast_by_key: dict[str, dict] = {}
    crew_entries: list[dict] = []
    crew_by_key: dict[str, dict] = {}

    def _add_person(entries, by_key, name: str, role: str = "", image: str = "", merge_roles: bool = False):
        clean = str(name or "").strip()
        if not clean:
            return
        k = clean.lower()
        if k in by_key:
            if role:
                if not by_key[k]["character"]:
                    by_key[k]["character"] = role.strip()
                elif merge_roles:
                    existing_parts = [p.strip() for p in by_key[k]["character"].split(",") if p.strip()]
                    existing_low = {p.lower() for p in existing_parts}
                    for part in role.split(","):
                        p = part.strip()
                        if p and p.lower() not in existing_low:
                            existing_parts.append(p)
                            existing_low.add(p.lower())
                    by_key[k]["character"] = ", ".join(existing_parts)
            if image and not by_key[k]["image"]:
                by_key[k]["image"] = image
            return
        item = {"name": clean, "character": role.strip(), "image": image.strip()}
        by_key[k] = item
        entries.append(item)

    for nm in (base_names or []):
        _add_person(cast_entries, cast_by_key, nm)
    for nm in (directors or []):
        _add_person(crew_entries, crew_by_key, nm, "Director", merge_roles=True)
    for nm in (writers or []):
        _add_person(crew_entries, crew_by_key, nm, "Writer", merge_roles=True)

    if str(media_type or "").lower() == "series" and imdb_id:
        tv_cast, tv_crew = _fetch_tvmaze_people(imdb_id)
        for c in tv_cast:
            _add_person(cast_entries, cast_by_key, c["name"], c.get("character", ""), c.get("image", ""))
        for c in tv_crew:
            _add_person(crew_entries, crew_by_key, c["name"], c.get("character", ""), c.get("image", ""), merge_roles=True)

    if len(cast_entries) < 6 and imdb_id:
        for c in _fetch_wikidata_cast(imdb_id):
            _add_person(cast_entries, cast_by_key, c["name"], c.get("character", ""), c.get("image", ""))

    if len(crew_entries) < 6 and imdb_id:
        for c in _fetch_wikidata_crew(imdb_id):
            _add_person(crew_entries, crew_by_key, c["name"], c.get("character", ""), c.get("image", ""), merge_roles=True)

    return _fill_missing_portraits(cast_entries), _fill_missing_portraits(crew_entries)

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

    base_cast = [str(c) for c in (raw.get("cast") or [])[:6] if c]
    raw_directors = [str(d) for d in (raw.get("director") or [])[:4] if d]
    raw_writers = [str(w) for w in (raw.get("writer") or [])[:4] if w]
    resolved_imdb = raw.get("imdb_id") or raw.get("id") or imdb_clean
    cast_details, crew_details = _build_people_details(resolved_imdb, raw.get("type") or media_type, base_cast, raw_directors, raw_writers)
    if not base_cast and cast_details:
        base_cast = [c["name"] for c in cast_details[:6]]

    info = {
        "imdbId": resolved_imdb,
        "imdbRating": rating,
        "releaseDate": str(raw.get("released") or "").strip(),
        "year": str(raw.get("releaseInfo") or raw.get("year") or "").strip(),
        "runtime": str(raw.get("runtime") or "").strip(),
        "genres": [str(g) for g in (raw.get("genres") or raw.get("genre") or [])[:5] if g],
        "cast": base_cast,
        "castDetails": cast_details,
        "crewDetails": crew_details,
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
            for field in ("imdbRating", "imdbId", "releaseDate", "year", "runtime", "genres", "cast", "castDetails", "crewDetails", "director", "background", "synopsis", "trailerId", "episodeMeta"):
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


def _fetch_wikipedia_person(name: str) -> dict:
    slug = urllib.parse.quote(str(name or "").strip().replace(" ", "_"))
    if not slug:
        return {}
    try:
        r = requests.get(
            f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}",
            headers={"User-Agent": "IPTVMinePro/1.0"},
            timeout=3.0,
        )
        if not r.ok:
            return {}
        d = r.json() or {}
        if d.get("type") == "disambiguation":
            return {}
        thumb = ((d.get("thumbnail") or {}).get("source") or (d.get("originalimage") or {}).get("source") or "").strip()
        return {
            "subtitle": str(d.get("description") or "").strip(),
            "bio": str(d.get("extract") or "").strip(),
            "image": thumb,
        }
    except Exception:
        return {}


def _fetch_tvmaze_person_credits(name: str) -> list[dict]:
    if not name:
        return []
    try:
        r = requests.get(
            f"https://api.tvmaze.com/search/people?q={urllib.parse.quote(name)}",
            headers={"User-Agent": CHROME_UA},
            timeout=3.0,
        )
        if not r.ok or not r.json():
            return []
        pid = ((r.json()[0] or {}).get("person") or {}).get("id")
        if not pid:
            return []
        credits = []
        for endpoint, default_role in (("castcredits", "Actor"), ("crewcredits", "Crew")):
            rc = requests.get(
                f"https://api.tvmaze.com/people/{pid}/{endpoint}?embed=show",
                headers={"User-Agent": CHROME_UA},
                timeout=3.0,
            )
            if not rc.ok:
                continue
            for item in (rc.json() or []):
                show = (item.get("_embedded") or {}).get("show") or {}
                title = str(show.get("name") or "").strip()
                if not title:
                    continue
                imdb_id = str((show.get("externals") or {}).get("imdb") or "").strip()
                prem = str(show.get("premiered") or "")[:4]
                img = ((show.get("image") or {}).get("medium") or (show.get("image") or {}).get("original") or "").strip()
                credits.append({
                    "title": title,
                    "year": prem,
                    "imdbId": imdb_id,
                    "poster": img or (f"https://images.metahub.space/poster/small/{imdb_id}/img" if imdb_id else ""),
                    "type": "series",
                    "role": str(item.get("type") or default_role).strip(),
                })
        return credits
    except Exception:
        return []


def _fetch_wikidata_person_data(nm_id: str, include_crew: bool = False) -> tuple[dict, list[dict]]:
    if not nm_id:
        return {}, []
    bio_info: dict = {}
    credits: list[dict] = []
    q_bio = (
        "SELECT ?born ?birthPlaceLabel WHERE { "
        f'?person wdt:P345 "{nm_id}" . '
        "OPTIONAL { ?person wdt:P569 ?born . } "
        "OPTIONAL { ?person wdt:P19 ?birthPlace . } "
        'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } '
        "} LIMIT 1"
    )
    prop_expr = "(wdt:P161|wdt:P57|wdt:P58)" if include_crew else "wdt:P161"
    q_films = (
        "SELECT ?filmLabel ?imdb ?year WHERE { "
        "{ SELECT ?film ?imdb (MIN(YEAR(?pub)) AS ?year) WHERE { "
        f'?person wdt:P345 "{nm_id}" . '
        f"?film {prop_expr} ?person . "
        "?film wdt:P345 ?imdb . "
        "OPTIONAL { ?film wdt:P577 ?pub . } "
        "} GROUP BY ?film ?imdb LIMIT 40 } "
        'SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } '
        "}"
    )
    try:
        rb = requests.get(
            "https://query.wikidata.org/sparql",
            params={"query": q_bio, "format": "json"},
            headers={"User-Agent": "IPTVMinePro/1.0"},
            timeout=3.5,
        )
        if rb.ok:
            rows = ((rb.json() or {}).get("results") or {}).get("bindings") or []
            if rows:
                b = rows[0]
                born = str((b.get("born") or {}).get("value") or "")[:10]
                bp = str((b.get("birthPlaceLabel") or {}).get("value") or "").strip()
                if re.fullmatch(r"Q\d+", bp):
                    bp = ""
                bio_info = {"born": born, "birthPlace": bp}
    except Exception:
        pass

    try:
        rf = requests.get(
            "https://query.wikidata.org/sparql",
            params={"query": q_films, "format": "json"},
            headers={"User-Agent": "IPTVMinePro/1.0"},
            timeout=5.0,
        )
        if rf.ok:
            for b in ((rf.json() or {}).get("results") or {}).get("bindings") or []:
                title = str((b.get("filmLabel") or {}).get("value") or "").strip()
                imdb = str((b.get("imdb") or {}).get("value") or "").strip()
                if not title or not imdb.startswith("tt") or re.fullmatch(r"Q\d+", title):
                    continue
                yr = str((b.get("year") or {}).get("value") or "")[:4]
                credits.append({
                    "title": title,
                    "year": yr if yr.isdigit() else "",
                    "imdbId": imdb,
                    "poster": f"https://images.metahub.space/poster/small/{imdb}/img",
                    "type": "movie",
                    "role": "",
                })
    except Exception:
        pass
    return bio_info, credits


def fetch_person_info(name: str, role_hint: str = "") -> dict:
    clean = str(name or "").strip()
    if len(clean) < 2:
        return {}
    ck = clean.lower()
    hit = _person_cache.get(ck)
    if hit and (time.time() - hit[1]) < IMDB_TTL:
        return hit[0]

    is_crew = bool(re.search(r"director|writer|producer|editor|composer|cinematography|creator|casting|designer", role_hint or "", re.I))
    with ThreadPoolExecutor(max_workers=3) as pool:
        f_imdb = pool.submit(_lookup_imdb_person, clean)
        f_wiki = pool.submit(_fetch_wikipedia_person, clean)
        f_tvm = pool.submit(_fetch_tvmaze_person_credits, clean)
        nm_id, imdb_img = f_imdb.result()
        wiki = f_wiki.result()
        tvm_credits = f_tvm.result()

    bio_extra, wd_credits = _fetch_wikidata_person_data(nm_id, include_crew=is_crew)
    if not wd_credits and not is_crew and nm_id:
        _, wd_credits = _fetch_wikidata_person_data(nm_id, include_crew=True)

    # Deduplicate & merge filmography (newest first)
    by_key: dict[str, dict] = {}
    for c in (wd_credits + tvm_credits):
        key = (c.get("imdbId") or c.get("title", "")).lower()
        if not key:
            continue
        if key in by_key:
            if not by_key[key].get("year") and c.get("year"):
                by_key[key]["year"] = c["year"]
            if not by_key[key].get("role") and c.get("role"):
                by_key[key]["role"] = c["role"]
            if c.get("type") == "series":
                by_key[key]["type"] = "series"
            continue
        by_key[key] = dict(c)

    credits = sorted(
        by_key.values(),
        key=lambda x: (int(x["year"]) if str(x.get("year", "")).isdigit() else 0, x.get("title", "")),
        reverse=True,
    )[:36]

    info = {
        "name": clean,
        "imdbId": nm_id,
        "image": imdb_img or wiki.get("image") or "",
        "subtitle": wiki.get("subtitle") or role_hint.strip(),
        "born": bio_extra.get("born") or "",
        "birthPlace": bio_extra.get("birthPlace") or "",
        "bio": wiki.get("bio") or "",
        "credits": credits,
    }
    _person_cache[ck] = (info, time.time())
    return info
