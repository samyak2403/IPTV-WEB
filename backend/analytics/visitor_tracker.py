import ipaddress
import threading
import time
import requests
from flask import request, session

from backend.auth import security
from backend.core import database

_geo_cache: dict[str, tuple[dict, float]] = {}
GEO_TTL = 24 * 3600.0
_SKIP_PREFIXES = ("/static/", "/api/proxy", "/api/health", "/api/stats", "/favicon.ico")


def _is_private_ip(ip: str) -> bool:
    try:
        obj = ipaddress.ip_address(ip)
        return obj.is_private or obj.is_loopback or obj.is_link_local or obj.is_reserved
    except ValueError:
        return True


def lookup_ip_geo(ip: str) -> dict:
    if not ip or _is_private_ip(ip):
        return {"country": "Local Network", "region": "LAN", "city": "Localhost", "isp": "Local"}
    hit = _geo_cache.get(ip)
    if hit and (time.time() - hit[1]) < GEO_TTL:
        return hit[0]

    # Try ipwho.is then ip-api.com (both free, no API key required)
    for url in (
        f"https://ipwho.is/{ip}",
        f"http://ip-api.com/json/{ip}?fields=status,country,regionName,city,isp",
    ):
        try:
            r = requests.get(url, timeout=3.5)
            if r.ok:
                d = r.json() or {}
                if d.get("success") is True or d.get("status") == "success":
                    info = {
                        "country": str(d.get("country") or ""),
                        "region": str(d.get("region") or d.get("regionName") or ""),
                        "city": str(d.get("city") or ""),
                        "isp": str((d.get("connection") or {}).get("isp") if isinstance(d.get("connection"), dict) else (d.get("isp") or "")),
                    }
                    _geo_cache[ip] = (info, time.time())
                    return info
        except Exception:
            continue
    return {"country": "Unknown", "region": "", "city": "", "isp": ""}


def format_location(geo: dict) -> str:
    parts = [p for p in (geo.get("city"), geo.get("region"), geo.get("country")) if p]
    return ", ".join(parts) or "Unknown"


def record_visit_async() -> None:
    """Non-blocking background request logger capturing IP, GeoIP location, path & user."""
    path = request.path or "/"
    if any(path.startswith(p) for p in _SKIP_PREFIXES):
        return
    # Log page navigations and key API calls (avoid noisy polling)
    if path.startswith("/api/admin/") or path == "/api/auth/me":
        return

    ip = security.get_client_ip()
    method = request.method or "GET"
    ua = request.headers.get("User-Agent", "")
    user_email = str(session.get("user_email") or "")

    def _worker():
        try:
            geo = lookup_ip_geo(ip)
            database.add_visitor_log(
                ip=ip,
                country=geo.get("country", ""),
                region=geo.get("region", ""),
                city=geo.get("city", ""),
                isp=geo.get("isp", ""),
                path=path,
                method=method,
                user_email=user_email,
                user_agent=ua,
            )
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True).start()
