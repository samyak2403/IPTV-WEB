import io
import os
import re
import struct
import time
import urllib.parse
import zipfile
import requests

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

VIDEO_EXTS = (".mp4", ".mkv", ".webm", ".m4v", ".mov", ".avi", ".ts")
_zip_index_cache: dict[str, tuple[list[dict], float]] = {}
ZIP_CACHE_TTL = 1800.0  # 30 minutes


def is_zip_url(url: str, content_type: str = "", content_disp: str = "", head_bytes: bytes = b"") -> bool:
    u_dec = urllib.parse.unquote(url or "").lower()
    ct = (content_type or "").lower()
    cd = (content_disp or "").lower()
    if head_bytes[:4] == b"PK\x03\x04":
        return True
    if "application/zip" in ct or "x-zip" in ct:
        return True
    if ".zip" in cd:
        return True
    if u_dec.split("?")[0].endswith(".zip") or '.zip"' in u_dec or ".zip&" in u_dec or ".zip%22" in (url or "").lower():
        return True
    return False


class HttpRangeFile(io.RawIOBase):
    """Seekable read-only file over an HTTP URL using Range requests (reads only ZIP Central Directory)."""

    def __init__(self, url: str, headers: dict | None = None, session: requests.Session | None = None):
        self.url = url
        self.session = session or requests.Session()
        self.headers = {"User-Agent": CHROME_UA, "Accept": "*/*"}
        for k, v in (headers or {}).items():
            if k and v:
                self.headers[str(k)] = str(v)
        self.pos = 0
        self.size = self._discover_size()

    def _discover_size(self) -> int:
        # Try Range: bytes=0-0 first (most reliable on S3/R2 presigned URLs where HEAD may differ)
        h = dict(self.headers)
        h["Range"] = "bytes=0-0"
        r = self.session.get(self.url, headers=h, timeout=15, allow_redirects=True)
        cr = r.headers.get("Content-Range", "")
        m = re.search(r"/(\d+)$", cr)
        if m:
            r.close()
            return int(m.group(1))
        cl = r.headers.get("Content-Length")
        r.close()
        if cl and cl.isdigit():
            return int(cl)
        raise RuntimeError("Remote server does not expose file size / HTTP Range support for this ZIP.")

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self.pos

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        if whence == io.SEEK_SET:
            self.pos = max(0, offset)
        elif whence == io.SEEK_CUR:
            self.pos = max(0, self.pos + offset)
        elif whence == io.SEEK_END:
            self.pos = max(0, self.size + offset)
        return self.pos

    def read(self, size: int = -1) -> bytes:
        if self.pos >= self.size:
            return b""
        if size is None or size < 0:
            end = self.size - 1
        else:
            end = min(self.size - 1, self.pos + size - 1)
        if end < self.pos:
            return b""
        h = dict(self.headers)
        h["Range"] = f"bytes={self.pos}-{end}"
        r = self.session.get(self.url, headers=h, timeout=20, allow_redirects=True)
        r.raise_for_status()
        data = r.content
        self.pos += len(data)
        return data


def _natural_sort_key(name: str):
    return [int(tok) if tok.isdigit() else tok.lower() for tok in re.split(r"(\d+)", name or "")]


def _pretty_episode_title(filename: str, idx: int) -> str:
    base = os.path.basename(filename or "")
    m = re.search(r"S0*(\d+)[ ._-]*E0*(\d+)", base, re.I)
    if m:
        return f"Episode {int(m.group(2))} • S{int(m.group(1)):02d}E{int(m.group(2)):02d}"
    m2 = re.search(r"(?:ep|episode)[ ._-]*0*(\d+)", base, re.I)
    if m2:
        return f"Episode {int(m2.group(1))}"
    clean = re.sub(r"\.[a-z0-9]{2,4}$", "", base, flags=re.I).replace(".", " ").strip()
    return clean or f"Episode {idx + 1}"


def list_remote_zip_videos(url: str, headers: dict | None = None) -> list[dict]:
    """Read only the remote ZIP Central Directory and return all video entries with exact byte offsets."""
    ck = url
    hit = _zip_index_cache.get(ck)
    if hit and (time.time() - hit[1]) < ZIP_CACHE_TTL:
        return hit[0]

    rf = HttpRangeFile(url, headers=headers)
    entries = []
    with zipfile.ZipFile(rf, "r") as zf:
        infos = [zi for zi in zf.infolist() if not zi.is_dir() and zi.filename.lower().endswith(VIDEO_EXTS)]
        infos.sort(key=lambda zi: _natural_sort_key(zi.filename))
        for idx, zi in enumerate(infos):
            # Read 30-byte local file header at zi.header_offset to compute exact raw data offset
            rf.seek(zi.header_offset)
            lfh = rf.read(30)
            data_offset = -1
            if len(lfh) == 30 and lfh[:4] == b"PK\x03\x04":
                fname_len, extra_len = struct.unpack("<HH", lfh[26:30])
                data_offset = zi.header_offset + 30 + fname_len + extra_len
            entries.append({
                "entry": zi.filename,
                "filename": os.path.basename(zi.filename),
                "title": _pretty_episode_title(zi.filename, idx),
                "size": zi.file_size,
                "compress_type": zi.compress_type,
                "stored": zi.compress_type == zipfile.ZIP_STORED,
                "data_offset": data_offset,
            })

    if entries:
        _zip_index_cache[ck] = (entries, time.time())
    return entries


def guess_video_mime(filename: str) -> str:
    low = (filename or "").lower()
    if low.endswith((".mp4", ".m4v")):
        return "video/mp4"
    if low.endswith(".webm"):
        return "video/webm"
    if low.endswith(".mkv"):
        return "video/webm"
    if low.endswith(".ts"):
        return "video/mp2t"
    return "application/octet-stream"
