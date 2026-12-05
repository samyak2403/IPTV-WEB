import re
import requests

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_TS_RE = re.compile(
    r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})"
)


def _to_ms(h: str, m: str, s: str, ms: str) -> int:
    return ((int(h) * 3600) + (int(m) * 60) + int(s)) * 1000 + int(ms)


def _fmt_vtt(total_ms: int) -> str:
    ms_clamped = max(0, int(total_ms))
    h = ms_clamped // 3600000
    rem = ms_clamped % 3600000
    m = rem // 60000
    rem %= 60000
    s = rem // 1000
    ms = rem % 1000
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def convert_to_webvtt(raw_text: str, offset_ms: int = 0) -> str:
    """Converts .srt or .vtt text into valid WEBVTT with optional millisecond sync offset."""
    text = (raw_text or "").lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")

    def _shift_match(m):
        start = _to_ms(m.group(1), m.group(2), m.group(3), m.group(4)) + offset_ms
        end = _to_ms(m.group(5), m.group(6), m.group(7), m.group(8)) + offset_ms
        if end < start:
            end = start + 500
        return f"{_fmt_vtt(start)} --> {_fmt_vtt(end)}"

    shifted = _TS_RE.sub(_shift_match, text)
    if shifted.lstrip().upper().startswith("WEBVTT"):
        return shifted
    # Strip standalone numeric SRT cue indices before timestamp lines
    lines = shifted.split("\n")
    cleaned = []
    for i, line in enumerate(lines):
        if line.strip().isdigit() and i + 1 < len(lines) and "-->" in lines[i + 1]:
            continue
        cleaned.append(line)
    return "WEBVTT\n\n" + "\n".join(cleaned).strip() + "\n"


def fetch_remote_subtitle(url: str) -> str:
    resp = requests.get(url.strip(), headers={"User-Agent": CHROME_UA, "Accept": "*/*"}, timeout=15)
    resp.raise_for_status()
    try:
        return resp.content.decode("utf-8-sig")
    except UnicodeDecodeError:
        return resp.content.decode("latin-1", errors="replace")
