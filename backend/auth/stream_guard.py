import base64
import hashlib
import hmac
import json
import secrets
import zlib
from flask import current_app


def _get_secret() -> bytes:
    try:
        key = current_app.secret_key
        if isinstance(key, bytes):
            return key
        if key:
            return str(key).encode("utf-8")
    except RuntimeError:
        pass
    from backend.core import database

    saved = database.get_setting("flask_secret_key", "")
    if not saved:
        saved = secrets.token_hex(32)
        database.set_setting("flask_secret_key", saved)
    return saved.encode("utf-8")


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def _seal_obj(payload: dict) -> str:
    raw = zlib.compress(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), 6)
    secret = _get_secret()
    enc_key = hashlib.sha256(secret + b"|stream-enc").digest()
    mac_key = hashlib.sha256(secret + b"|stream-mac").digest()
    nonce = secrets.token_bytes(12)
    ks = _keystream(enc_key, nonce, len(raw))
    ct = bytes(a ^ b for a, b in zip(raw, ks))
    tag = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(nonce + ct + tag).decode("ascii").rstrip("=")


def _unseal_obj(token: str) -> dict | None:
    tok = str(token or "").strip()
    if not tok:
        return None
    try:
        pad = "=" * (-len(tok) % 4)
        blob = base64.urlsafe_b64decode(tok + pad)
        if len(blob) < 12 + 16 + 1:
            return None
        nonce, ct, tag = blob[:12], blob[12:-16], blob[-16:]
        secret = _get_secret()
        enc_key = hashlib.sha256(secret + b"|stream-enc").digest()
        mac_key = hashlib.sha256(secret + b"|stream-mac").digest()
        expected_tag = hmac.new(mac_key, nonce + ct, hashlib.sha256).digest()[:16]
        if not hmac.compare_digest(tag, expected_tag):
            return None
        ks = _keystream(enc_key, nonce, len(ct))
        raw = bytes(a ^ b for a, b in zip(ct, ks))
        data = json.loads(zlib.decompress(raw).decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def seal_stream(url: str, headers: dict | None = None) -> str:
    """Encrypt and MAC-authenticate a stream URL + headers into an opaque URL-safe token."""
    payload: dict = {"u": str(url or "").strip()}
    if headers and isinstance(headers, dict):
        clean_hdrs = {str(k): str(v) for k, v in headers.items() if k and v}
        if clean_hdrs:
            payload["h"] = clean_hdrs
    return _seal_obj(payload)


def unseal_stream(token: str) -> tuple[str, dict] | None:
    """Verify and decrypt an opaque stream token, returning (url, headers) or None if invalid."""
    data = _unseal_obj(token)
    if not data:
        return None
    url = str(data.get("u") or "").strip()
    if not url.lower().startswith(("http://", "https://")):
        return None
    hdrs = data.get("h") if isinstance(data.get("h"), dict) else {}
    return url, {str(k): str(v) for k, v in hdrs.items() if k and v}


def seal_ref(value: str) -> str:
    """Seal an opaque scraper source reference (URL, path, or JSON blob) as 'ref:<token>'."""
    s = str(value or "").strip()
    if not s or s.startswith(("ref:", "/api/")):
        return s
    return "ref:" + _seal_obj({"r": s})


def unseal_ref(value: str) -> str | None:
    """Unseal a 'ref:<token>' reference; returns None if tampered, or passes through plain values."""
    s = str(value or "").strip()
    if not s.startswith("ref:"):
        return s
    data = _unseal_obj(s[4:])
    if not data:
        return None
    raw = data.get("r")
    return str(raw) if raw else None
