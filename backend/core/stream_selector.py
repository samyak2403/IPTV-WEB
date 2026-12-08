from concurrent.futures import ThreadPoolExecutor, as_completed
import time
import requests

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

DEAD_MARKERS = (
    "<!doctype html",
    "<html",
    "daily_limit_exceeded",
    "daily limit",
    "limit exceeded",
    "download limit",
    "too many requests",
    "rate limit",
    "quota exceeded",
    "bandwidth limit",
    "stream expired",
    "link expired",
    "file not found",
    "google drive - virus scan warning",
)

ARCHIVE_EXTS = (".rar", ".7z", ".tar", ".gz", ".torrent", ".apk", ".exe")
DOWNLOAD_ONLY_HINTS = ("download only", "download-only", "gdrive (download", "gdflix", "gdtot")


def classify_probe(status_code: int, content_type: str, head_bytes: bytes, url: str = "") -> tuple[str, int]:
    """Return (tier, browser_compat_rank). Lower browser_compat_rank = better for HTML5 browser playback."""
    ct = (content_type or "").lower()
    url_clean = (url or "").lower().split("?")[0]
    if any(url_clean.endswith(ext) for ext in ARCHIVE_EXTS):
        return "DEAD", 9
    if any(t in ct for t in ("application/x-rar", "application/pdf", "image/")):
        return "DEAD", 9

    head_lower = head_bytes.decode("latin-1", errors="ignore").lstrip().lower()
    if 200 <= status_code <= 299:
        is_html = (ct.startswith("text/html") or "xhtml" in ct) and (
            head_lower.startswith("<!doctype html")
            or head_lower.startswith("<html")
            or "<head" in head_lower
            or "<body" in head_lower
        )
        is_dead_text = any(m in head_lower for m in DEAD_MARKERS)
        is_error_json = "json" in ct and any(
            k in head_lower for k in ("limit", "expired", "error", "not found")
        )
        if is_html or is_dead_text or is_error_json:
            return "DEAD", 9

        # Detect HTTP-Range-streamable .zip season packs (VLC-style remote ZIP streaming!)
        if head_bytes[:4] == b"PK\x03\x04" or "application/zip" in ct or ".zip" in (url or "").lower():
            return "ZIP_PACK", 2

        # Browser playability scoring
        is_ebml_mkv = head_bytes[:4] == b"\x1a\x45\xdf\xa3"
        if "mpegurl" in ct or url_clean.endswith(".m3u8") or head_lower.startswith("#extm3u"):
            return "FAST_LIVE", 0
        if "video/mp4" in ct or "video/webm" in ct or url_clean.endswith((".mp4", ".m4v", ".webm")):
            return "FAST_LIVE", 0
        if "matroska" in ct or "x-msvideo" in ct or url_clean.endswith((".mkv", ".avi", ".flv")) or is_ebml_mkv:
            return "FAST_LIVE", 2
        return "FAST_LIVE", 1
    if status_code in (401, 403):
        return "RECOVERABLE", 2
    return "DEAD", 9


def _extract_total_size(resp, ct: str, url: str) -> int | None:
    """Extract total byte size from Content-Range (206/416) or Content-Length (200/HEAD) for non-HLS streams."""
    if "mpegurl" in (ct or "").lower() or (url or "").lower().split("?")[0].endswith(".m3u8"):
        return None
    cr = resp.headers.get("Content-Range", "")
    if "/" in cr:
        total = cr.rsplit("/", 1)[-1].strip()
        if total.isdigit() and int(total) > 0:
            return int(total)
    if resp.status_code == 200:
        cl = (resp.headers.get("Content-Length") or "").strip()
        if cl.isdigit() and int(cl) > 0:
            return int(cl)
    return None


def _head_content_length(url: str, hdrs: dict, timeout_sec: float) -> int | None:
    """Fallback HEAD probe without Range to read Content-Length when Range GET omitted total size."""
    head_hdrs = {k: v for k, v in hdrs.items() if k.lower() != "range"}
    try:
        resp = requests.head(url, headers=head_hdrs, timeout=timeout_sec, allow_redirects=True)
        try:
            if 200 <= resp.status_code <= 299:
                return _extract_total_size(resp, resp.headers.get("Content-Type", ""), resp.url or url)
        finally:
            resp.close()
    except Exception:
        pass
    return None


def _probe_one(stream: dict, timeout_sec: float = 2.6) -> tuple[dict, str, int, float, int | None]:
    raw_url = (stream.get("link") or "").strip()
    url, piped_hdrs = (raw_url.split("|", 1)[0].strip(), {}) if "|" not in raw_url else (raw_url.split("|", 1)[0].strip(), dict(p.split("=", 1) for p in raw_url.split("|", 1)[1].split("&") if "=" in p))
    if not url.lower().startswith(("http://", "https://")):
        return stream, ("FAST_LIVE" if url.lower().startswith(("rtmp://", "rtmps://")) else "DEAD"), 2, 0.0, None

    url_path = url.lower().split("?")[0].split("#")[0]
    is_playlist = url_path.endswith((".m3u8", ".m3u"))
    hdrs = {"User-Agent": CHROME_UA, "Accept": "*/*"}
    if not is_playlist:
        hdrs["Range"] = "bytes=0-1023"
    for k, v in {**piped_hdrs, **(stream.get("headers") or {})}.items():
        if str(k).strip() and str(v).strip():
            hdrs[str(k).strip()] = str(v).strip()

    start = time.monotonic()
    try:
        with requests.get(url, headers=hdrs, stream=True, timeout=timeout_sec, allow_redirects=True) as resp:
            elapsed_ms = (time.monotonic() - start) * 1000.0
            ct = resp.headers.get("Content-Type", "")
            head = b""
            if 200 <= resp.status_code <= 299:
                for chunk in resp.iter_content(chunk_size=1024):
                    head += chunk
                    if len(head) >= 1024:
                        break
            tier, compat = classify_probe(resp.status_code, ct, head, resp.url or url)
            final_url = resp.url or url
            size_bytes = _extract_total_size(resp, ct, final_url) if (tier != "DEAD" and 200 <= resp.status_code <= 299) else None
        if tier != "DEAD" and size_bytes is None and not (
            "mpegurl" in (ct or "").lower() or final_url.lower().split("?")[0].endswith(".m3u8")
        ):
            size_bytes = _head_content_length(url, hdrs, timeout_sec)
        return stream, tier, compat, elapsed_ms, size_bytes
    except (requests.exceptions.ConnectionError, requests.exceptions.InvalidURL):
        return stream, "DEAD", 9, 99999.0, None
    except Exception:
        return stream, "RECOVERABLE", 2, 99999.0, None


def enrich_stream_sizes(streams: list[dict], timeout_sec: float = 2.2) -> list[dict]:
    """Best-effort parallel HEAD size lookup for streams missing size_bytes."""
    targets = [(i, s) for i, s in enumerate(streams or []) if isinstance(s, dict) and not s.get("size_bytes")]
    if not targets:
        return streams
    out = [dict(s) for s in streams]

    def _check(item: dict) -> int | None:
        u = (item.get("link") or "").strip()
        if not u.lower().startswith(("http://", "https://")) or ".m3u8" in u.lower():
            return None
        hdrs = {"User-Agent": CHROME_UA, "Accept": "*/*"}
        for k, v in (item.get("headers") or {}).items():
            if k and v:
                hdrs[str(k)] = str(v)
        return _head_content_length(u, hdrs, timeout_sec)

    with ThreadPoolExecutor(max_workers=min(len(targets), 8)) as pool:
        futs = {pool.submit(_check, s): i for i, s in targets}
        for fut in as_completed(futs):
            idx = futs[fut]
            try:
                sz = fut.result()
                if sz:
                    out[idx]["size_bytes"] = sz
            except Exception:
                pass
    return out


def filter_and_rank_playable(streams: list[dict], prefer_h264: bool = True, timeout_sec: float = 2.6) -> list[dict]:
    if not streams:
        return []

    head = streams[:16]
    tail = streams[16:]
    results: list[tuple[int, dict, str, int, float, int | None]] = []

    with ThreadPoolExecutor(max_workers=min(len(head), 12)) as pool:
        fut_map = {pool.submit(_probe_one, s, timeout_sec): idx for idx, s in enumerate(head)}
        for fut in as_completed(fut_map):
            idx = fut_map[fut]
            try:
                stream, tier, compat, latency, size_bytes = fut.result()
                results.append((idx, stream, tier, compat, latency, size_bytes))
            except Exception:
                results.append((idx, head[idx], "RECOVERABLE", 2, 99999.0, None))

    tier_rank = {"FAST_LIVE": 0, "ZIP_PACK": 1, "RECOVERABLE": 2, "DEAD": 3}

    def download_only_penalty(s: dict) -> int:
        label = f"{s.get('server', '')} {s.get('quality', '')}".lower()
        if any(h in label for h in DOWNLOAD_ONLY_HINTS):
            return 2
        if "gdrive" in label or "drive.google.com" in (s.get("link") or "").lower():
            return 1
        return 0

    def codec_penalty(s: dict) -> int:
        if not prefer_h264:
            return 0
        label = f"{s.get('server', '')} {s.get('quality', '')} {s.get('link', '')}".lower()
        return 1 if any(tok in label for tok in ("10bit", "10-bit", "hevc", "x265", "h265")) else 0

    playable = [r for r in results if r[2] != "DEAD"]
    playable.sort(
        key=lambda r: (
            download_only_penalty(r[1]),
            tier_rank[r[2]],
            r[3],
            codec_penalty(r[1]),
            r[4] + r[0] * 60.0,
        )
    )
    out = []
    for r in playable:
        item = dict(r[1])
        if r[2] == "ZIP_PACK":
            item["is_zip_pack"] = True
        if r[5] and not item.get("size_bytes"):
            item["size_bytes"] = r[5]
        out.append(item)
    return out + tail
