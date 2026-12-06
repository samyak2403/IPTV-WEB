from flask import Blueprint, jsonify, request

from backend.auth import security
from backend.core import database, imdb_meta, m3u_parser, vega_runner

bp = Blueprint("movies", __name__)


@bp.route("/api/movies/home")
def api_movies_home():
    """Multi-scraper fallback Home feed (per-user cache isolation)."""
    owner = security.get_owner_key()
    force = request.args.get("refresh") == "1"
    vega_providers = database.list_providers(provider_type="VEGA", active_only=True, owner_key=owner)
    if not vega_providers:
        return jsonify({"rows": [], "scraper": None, "error": "Add a Vega Movies provider in Settings."})

    selected_url = database.get_setting("selected_vega_provider", "", owner_key=owner)
    provider = next((p for p in vega_providers if p["url"] == selected_url), vega_providers[0])
    installed = set(database.get_installed_extensions(owner_key=owner))
    if not installed:
        return jsonify({"rows": [], "scraper": None, "error": "Install at least one extension in Settings > Extensions."})

    manifest = vega_runner.fetch_manifest(provider["url"])
    installed_scrapers = [m for m in manifest if m["value"] in installed]
    errors = []

    for scraper in installed_scrapers:
        try:
            cat_res = vega_runner.get_catalog(provider["url"], scraper["value"], force_refresh=force, owner_key=owner)
            catalogs = (cat_res.get("catalog") or [])[:4]
            rows = []
            if not catalogs:
                posts = vega_runner.get_posts(provider["url"], scraper["value"], "", 1, force_refresh=force, owner_key=owner)
                if posts:
                    rows.append({"title": "Featured", "filter": "", "items": posts[:15]})
            else:
                for cat in catalogs:
                    posts = vega_runner.get_posts(provider["url"], scraper["value"], cat.get("filter", ""), 1, force_refresh=force, owner_key=owner)
                    if posts:
                        rows.append({"title": cat.get("title", "Movies"), "filter": cat.get("filter", ""), "items": posts[:15]})
            if rows:
                return jsonify({
                    "provider_url": provider["url"],
                    "scraper": scraper,
                    "rows": rows,
                })
        except Exception as exc:
            errors.append(f"{scraper['display_name']}: {exc}")

    return jsonify({
        "provider_url": provider["url"],
        "scraper": installed_scrapers[0] if installed_scrapers else None,
        "rows": [],
        "error": "; ".join(errors) or "No content returned by installed extensions.",
    })


@bp.route("/api/movies/catalog")
def api_movies_catalog():
    provider_url = (request.args.get("provider_url") or "").strip()
    scraper = (request.args.get("scraper") or "").strip()
    if not provider_url or not scraper:
        return jsonify({"error": "provider_url and scraper are required"}), 400
    try:
        res = vega_runner.get_catalog(provider_url, scraper, force_refresh=request.args.get("refresh") == "1", owner_key=security.get_owner_key())
        return jsonify(res)
    except Exception as exc:
        return jsonify({"catalog": [], "genres": [], "error": str(exc)}), 502


@bp.route("/api/movies/posts")
def api_movies_posts():
    provider_url = (request.args.get("provider_url") or "").strip()
    scraper = (request.args.get("scraper") or "").strip()
    filter_str = request.args.get("filter", "")
    page = int(request.args.get("page", "1") or 1)
    if not provider_url or not scraper:
        return jsonify({"error": "provider_url and scraper are required"}), 400
    try:
        items = vega_runner.get_posts(provider_url, scraper, filter_str, page, force_refresh=request.args.get("refresh") == "1", owner_key=security.get_owner_key())
        return jsonify({"items": items, "page": page})
    except Exception as exc:
        return jsonify({"items": [], "error": str(exc)}), 502


@bp.route("/api/movies/search")
def api_movies_search():
    provider_url = (request.args.get("provider_url") or "").strip()
    scraper = (request.args.get("scraper") or "").strip()
    q = (request.args.get("q") or "").strip()
    page = int(request.args.get("page", "1") or 1)
    if not provider_url or not scraper or not q:
        return jsonify({"items": []})
    try:
        items = vega_runner.search_posts(provider_url, scraper, q, page, owner_key=security.get_owner_key())
        return jsonify({"items": items})
    except Exception as exc:
        return jsonify({"items": [], "error": str(exc)}), 502


@bp.route("/api/movies/meta")
def api_movies_meta():
    provider_url = (request.args.get("provider_url") or "").strip()
    scraper = (request.args.get("scraper") or "").strip()
    link = (request.args.get("link") or "").strip()
    fallback_title = (request.args.get("title") or "").strip()
    force = request.args.get("refresh") == "1"
    if not provider_url or not scraper or not link:
        return jsonify({"error": "provider_url, scraper, and link are required"}), 400
    try:
        meta = vega_runner.get_meta(provider_url, scraper, link, force_refresh=force, owner_key=security.get_owner_key())
        meta = imdb_meta.enrich_meta(meta, fallback_title=fallback_title)
        return jsonify({"meta": meta})
    except Exception as exc:
        return jsonify({"meta": {}, "error": str(exc)}), 502


@bp.route("/api/movies/episodes")
def api_movies_episodes():
    provider_url = (request.args.get("provider_url") or "").strip()
    scraper = (request.args.get("scraper") or "").strip()
    url = (request.args.get("url") or "").strip()
    if not provider_url or not scraper or not url:
        return jsonify({"episodes": []})
    try:
        eps = vega_runner.get_episodes(provider_url, scraper, url, force_refresh=request.args.get("refresh") == "1", owner_key=security.get_owner_key())
        return jsonify({"episodes": eps})
    except Exception as exc:
        return jsonify({"episodes": [], "error": str(exc)}), 502


@bp.route("/api/movies/resolve-stream", methods=["POST"])
def api_movies_resolve_stream():
    data = request.get_json(silent=True) or {}
    provider_url = (data.get("provider_url") or "").strip()
    scraper = (data.get("scraper") or "").strip()
    link = (data.get("link") or "").strip()
    media_type = data.get("type") or "movie"
    meta = data.get("meta")
    if not provider_url or not scraper or not link:
        return jsonify({"error": "provider_url, scraper, and link are required"}), 400
    result = vega_runner.resolve_with_auto_fallback(
        repo_url=provider_url,
        scraper_value=scraper,
        initial_link=link,
        media_type=media_type,
        meta=meta,
    )
    return jsonify(result)


def _search_vod_extensions(raw_q: str, owner: str, max_scrapers: int = 3) -> list[dict]:
    from concurrent.futures import ThreadPoolExecutor, as_completed

    matched_movies = []
    vega_providers = database.list_providers(provider_type="VEGA", active_only=True, owner_key=owner)
    installed = set(database.get_installed_extensions(owner_key=owner))
    if not (vega_providers and installed and len(raw_q) >= 2):
        return matched_movies

    selected_url = database.get_setting("selected_vega_provider", "", owner_key=owner)
    provider = next((p for p in vega_providers if p["url"] == selected_url), vega_providers[0])
    try:
        manifest = vega_runner.fetch_manifest(provider["url"])
        scrapers = [m for m in manifest if m["value"] in installed][:max_scrapers]
    except Exception:
        scrapers = [{"value": v, "display_name": v} for v in list(installed)[:max_scrapers]]

    def _search_one(scr):
        items = vega_runner.search_posts(provider["url"], scr["value"], raw_q, page=1, owner_key=owner)
        out = []
        for it in (items or [])[:15]:
            if isinstance(it, dict) and it.get("link"):
                out.append({
                    "title": it.get("title") or "Untitled",
                    "image": it.get("image") or "",
                    "link": it.get("link"),
                    "provider_url": provider["url"],
                    "scraper_value": scr["value"],
                    "scraper_name": scr.get("display_name") or scr["value"],
                })
        return out

    if scrapers:
        with ThreadPoolExecutor(max_workers=len(scrapers)) as pool:
            futs = [pool.submit(_search_one, s) for s in scrapers]
            for fut in as_completed(futs):
                try:
                    matched_movies.extend(fut.result())
                except Exception:
                    pass
    return matched_movies


@bp.route("/api/search")
def api_global_search():
    owner = security.get_owner_key()
    raw_q = (request.args.get("q") or "").strip()
    q = raw_q.lower()
    if not q:
        return jsonify({"movies": [], "channels": [], "videos": [], "history": [], "bookmarks": []})

    # 1. Search installed VOD extensions (movies & series) in parallel
    matched_movies = _search_vod_extensions(raw_q, owner)

    # 2. Search Live TV channels, direct videos, history & bookmarks
    iptv_providers = database.list_providers(provider_type="IPTV", active_only=True, owner_key=owner)
    matched_channels = []
    for prov in iptv_providers:
        try:
            chs = m3u_parser.fetch_m3u_channels(prov["url"], source_name=prov["name"], user_agent=prov.get("user_agent", ""))
            matched_channels.extend([c for c in chs if q in c["name"].lower() or q in c["group"].lower()])
        except Exception:
            pass
    videos = [p for p in database.list_providers(provider_type="VIDEO", active_only=True, owner_key=owner) if q in p["name"].lower()]
    hist = [h for h in database.list_watch_history(limit=50, owner_key=owner) if q in h["title"].lower()]
    bms = [b for b in database.list_bookmarks(owner_key=owner) if q in b["title"].lower()]
    return jsonify({
        "movies": matched_movies[:30],
        "channels": matched_channels[:40],
        "videos": videos[:20],
        "history": hist[:20],
        "bookmarks": bms[:20],
    })


@bp.route("/api/movies/trailer")
def api_movies_trailer():
    title = (request.args.get("title") or "").strip()
    year = (request.args.get("year") or "").strip()
    if not title:
        return jsonify({"trailerId": ""})
    vid = imdb_meta.search_youtube_trailer(title, year)
    return jsonify({
        "trailerId": vid,
        "embedUrl": f"https://www.youtube-nocookie.com/embed/{vid}?rel=0" if vid else "",
        "watchUrl": f"https://www.youtube.com/watch?v={vid}" if vid else "",
    })


@bp.route("/api/movies/person")
def api_movies_person():
    name = (request.args.get("name") or "").strip()
    role = (request.args.get("role") or "").strip()
    if not name:
        return jsonify({"error": "name is required"}), 400
    return jsonify({"person": imdb_meta.fetch_person_info(name, role)})


@bp.route("/api/movies/credit-detail")
def api_movies_credit_detail():
    import re

    title = (request.args.get("title") or "").strip()
    imdb_id = (request.args.get("imdb_id") or "").strip()
    media_type = (request.args.get("type") or "movie").strip()
    year = (request.args.get("year") or "").strip()
    if not title and not imdb_id:
        return jsonify({"error": "title or imdb_id is required"}), 400

    owner = security.get_owner_key()
    candidates = _search_vod_extensions(title, owner) if title else []
    if candidates:
        norm = lambda s: re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()
        target_norm = norm(title)

        def _score(item):
            t_raw = (item.get("title") or "").lower()
            t_clean = norm(re.sub(r"\b(19|20)\d{2}\b.*$", "", t_raw))
            exact = 1 if (t_clean == target_norm or norm(t_raw).startswith(target_norm)) else 0
            contains = 1 if target_norm and target_norm in norm(t_raw) else 0
            yr_hit = 1 if (year and year in t_raw) else 0
            return (exact, yr_hit, contains)

        best = max(candidates, key=_score)
        if _score(best)[0] or _score(best)[2]:
            return jsonify({
                "match": {
                    "title": best["title"],
                    "image": best.get("image") or "",
                    "link": best["link"],
                    "providerUrl": best["provider_url"],
                    "scraperValue": best["scraper_value"],
                }
            })

    meta = imdb_meta.enrich_meta(
        {"title": title, "imdbId": imdb_id, "type": media_type, "year": year, "linkList": []},
        fallback_title=title,
    )
    return jsonify({"meta": meta})
