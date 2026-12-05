import os
import re
import secrets
import threading
import time
from flask import request

_lock = threading.Lock()
_tokens: dict[str, float] = {}  # token -> expires_at
_TOKEN_TTL = 60.0
_MAX_TOKENS = 400
_cached_bundle: tuple[float, str] | None = None

_JS_PARTS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "js")
_JS_PART_FILES = (
    "01_core_nav.js",
    "02_movies_detail.js",
    "03_player_library.js",
    "04_auth_admin_legal.js",
)


def issue_js_token() -> str:
    now = time.time()
    tok = secrets.token_urlsafe(24)
    with _lock:
        # Prune expired tokens
        if len(_tokens) >= _MAX_TOKENS:
            expired = [k for k, exp in _tokens.items() if now > exp]
            for k in expired:
                _tokens.pop(k, None)
            while len(_tokens) >= _MAX_TOKENS:
                _tokens.pop(next(iter(_tokens)), None)
        _tokens[tok] = now + _TOKEN_TTL
    return tok


def consume_js_token(token: str) -> bool:
    """Validate and consume a one-time script token, blocking direct tab navigation and external fetches."""
    dest = (request.headers.get("Sec-Fetch-Dest") or "").lower()
    site = (request.headers.get("Sec-Fetch-Site") or "").lower()
    # Block direct address-bar navigation (Sec-Fetch-Dest: document) and cross-site fetches
    if dest and dest != "script":
        return False
    if site and site not in ("same-origin", "same-site"):
        return False
    # If Sec-Fetch headers are absent (older browsers), require same-host Referer
    if not dest:
        ref = (request.headers.get("Referer") or "").lower()
        host = (request.host or "").lower()
        if not ref or (host and host not in ref):
            return False

    now = time.time()
    with _lock:
        exp = _tokens.pop(token, None)
    return exp is not None and now <= exp


def get_protected_js() -> str:
    """Assemble the 4 private JS modules in order and strip full-line comments/blank lines (cached by mtime)."""
    global _cached_bundle
    part_paths = [os.path.join(_JS_PARTS_DIR, f) for f in _JS_PART_FILES]
    mtime = max(os.path.getmtime(p) for p in part_paths)
    if _cached_bundle and _cached_bundle[0] == mtime:
        return _cached_bundle[1]
    raw = "\n".join(open(p, "r", encoding="utf-8").read() for p in part_paths)
    # Safe line-level comment & blank-line compaction (preserves all JS regexes & template literals)
    lines = []
    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("//"):
            continue
        lines.append(s)
    compacted = "\n".join(lines)
    _cached_bundle = (mtime, compacted)
    return compacted
