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


def _probe_one(stream: dict, timeout_sec: float = 2.6) -> tuple[dict, str, int, float]:
    url = (stream.get("link") or "").strip()
    if not url.lower().startswith(("http://", "https://")):
        return stream, ("FAST_LIVE" if url.lower().startswith(("rtmp://", "rtmps://")) else "DEAD"), 2, 0.0

    hdrs = {"User-Agent": CHROME_UA, "Accept": "*/*", "Range": "bytes=0-1023"}
    for k, v in (stream.get("headers") or {}).items():
        if k and v:
            hdrs[str(k)] = str(v)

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
            return stream, tier, compat, elapsed_ms
    except (requests.exceptions.ConnectionError, requests.exceptions.InvalidURL):
        return stream, "DEAD", 9, 99999.0
    except Exception:
        return stream, "RECOVERABLE", 2, 99999.0


def filter_and_rank_playable(streams: list[dict], prefer_h264: bool = True, timeout_sec: float = 2.6) -> list[dict]:
    if not streams:
        return []

    head = streams[:10]
    tail = streams[10:]
    results: list[tuple[int, dict, str, int, float]] = []

    with ThreadPoolExecutor(max_workers=min(len(head), 10)) as pool:
        fut_map = {pool.submit(_probe_one, s, timeout_sec): idx for idx, s in enumerate(head)}
        for fut in as_completed(fut_map):
            idx = fut_map[fut]
            try:
                stream, tier, compat, latency = fut.result()
                results.append((idx, stream, tier, compat, latency))
            except Exception:
                results.append((idx, head[idx], "RECOVERABLE", 2, 99999.0))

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
        out.append(item)
    return out + tail
