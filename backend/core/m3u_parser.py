import re
import time
import requests

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_ATTR_RE = re.compile(r'([a-zA-Z0-9_-]+)="([^"]*)"')
_playlist_cache: dict[str, tuple[list[dict], float]] = {}
PLAYLIST_TTL_SEC = 600.0


def parse_m3u_content(text: str, source_name: str = "") -> list[dict]:
    channels: list[dict] = []
    lines = text.splitlines()
    current_meta: dict | None = None
    pending_headers: dict[str, str] = {}

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#EXTINF:"):
            attrs = dict(_ATTR_RE.findall(line))
            comma_idx = line.rfind(",")
            title = line[comma_idx + 1 :].strip() if comma_idx != -1 else attrs.get("tvg-name", "Unknown Channel")
            current_meta = {
                "name": title or attrs.get("tvg-name", "Unknown Channel"),
                "logo": attrs.get("tvg-logo", ""),
                "group": attrs.get("group-title", "Uncategorized") or "Uncategorized",
                "tvg_id": attrs.get("tvg-id", ""),
                "source": source_name,
            }
            pending_headers = {}
        elif line.startswith("#EXTVLCOPT:"):
            opt = line[len("#EXTVLCOPT:") :].strip()
            if opt.lower().startswith("http-user-agent="):
                pending_headers["User-Agent"] = opt.split("=", 1)[1].strip()
            elif opt.lower().startswith("http-referrer=") or opt.lower().startswith("http-referer="):
                pending_headers["Referer"] = opt.split("=", 1)[1].strip()
        elif line.startswith("#"):
            continue
        else:
            stream_url = line
            headers = dict(pending_headers)
            if "|" in stream_url:
                base, hdr_str = stream_url.split("|", 1)
                stream_url = base.strip()
                for part in hdr_str.split("&"):
                    if "=" in part:
                        k, v = part.split("=", 1)
                        headers[k.strip()] = v.strip()
            meta = current_meta or {
                "name": stream_url.rsplit("/", 1)[-1] or "Live Stream",
                "logo": "",
                "group": "Uncategorized",
                "tvg_id": "",
                "source": source_name,
            }
            channels.append({**meta, "url": stream_url, "headers": headers})
            current_meta = None
            pending_headers = {}

    return channels


def fetch_m3u_channels(url: str, source_name: str = "", user_agent: str = "", force_refresh: bool = False) -> list[dict]:
    now = time.time()
    cached = _playlist_cache.get(url)
    if not force_refresh and cached and (now - cached[1]) < PLAYLIST_TTL_SEC:
        return cached[0]

    if url.startswith("file://"):
        local_path = url[len("file://"):]
        with open(local_path, "r", encoding="utf-8", errors="replace") as lf:
            channels = parse_m3u_content(lf.read(), source_name=source_name)
    else:
        headers = {"User-Agent": user_agent or CHROME_UA, "Accept": "*/*"}
        resp = requests.get(url, headers=headers, timeout=20)
        resp.raise_for_status()
        resp.encoding = "utf-8"
        channels = parse_m3u_content(resp.text, source_name=source_name)
    _playlist_cache[url] = (channels, now)
    return channels


def clear_playlist_cache():
    _playlist_cache.clear()
