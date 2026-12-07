import base64
import hashlib
import hmac
import os
import secrets
import time
from flask import current_app, request

_TOKEN_TTL = 120.0
_cached_bundle: tuple[float, str] | None = None

_JS_PARTS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "js")
_JS_PART_FILES = (
    "01_core_nav.js",
    "02_movies_detail.js",
    "03_player_library.js",
    "04_auth_admin_legal.js",
)


def _get_signing_key() -> bytes:
    try:
        key = current_app.secret_key
        if isinstance(key, bytes):
            return key
        if key:
            return str(key).encode("utf-8")
    except RuntimeError:
        pass
    from backend.auth import stream_guard
    return stream_guard._get_secret()


def _sign_payload(payload: str) -> str:
    mac_key = hashlib.sha256(_get_signing_key() + b"|js-asset").digest()
    sig = hmac.new(mac_key, payload.encode("ascii"), hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")


def issue_js_token() -> str:
    exp = int(time.time() + _TOKEN_TTL)
    nonce = secrets.token_urlsafe(12)
    payload = f"{exp}.{nonce}"
    return f"{payload}.{_sign_payload(payload)}"


def consume_js_token(token: str) -> bool:
    """Validate a signed short-lived script token, blocking direct tab navigation and external fetches."""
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

    parts = str(token or "").strip().split(".")
    if len(parts) != 3:
        return False
    exp_str, nonce, sig = parts
    if not exp_str.isdigit() or not nonce or not sig:
        return False
    if time.time() > int(exp_str):
        return False
    expected = _sign_payload(f"{exp_str}.{nonce}")
    return hmac.compare_digest(sig, expected)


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
