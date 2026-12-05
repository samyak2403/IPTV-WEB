import socket
import time
import urllib.parse
import requests

DOH_MODES = {
    "cloudflare": {
        "key": "cloudflare",
        "title": "Cloudflare (1.1.1.1)",
        "subtitle": "Fast, privacy-first DNS resolver with zero logging",
        "badge": "Recommended",
        "urls": [
            "https://1.1.1.1/dns-query?name={host}&type=A",
            "https://cloudflare-dns.com/dns-query?name={host}&type=A",
            "https://1.0.0.1/dns-query?name={host}&type=A",
        ],
    },
    "google": {
        "key": "google",
        "title": "Google (8.8.8.8)",
        "subtitle": "Reliable, globally distributed public DNS by Google",
        "badge": "Reliable",
        "urls": [
            "https://8.8.8.8/resolve?name={host}&type=A",
            "https://dns.google/resolve?name={host}&type=A",
        ],
    },
    "adguard": {
        "key": "adguard",
        "title": "AdGuard DNS",
        "subtitle": "Privacy protection with built-in ad and tracker blocking",
        "badge": "Ad-Blocking",
        "urls": [
            "https://dns.adguard-dns.com/resolve?name={host}&type=A",
            "https://94.140.14.14/resolve?name={host}&type=A",
        ],
    },
    "custom": {
        "key": "custom",
        "title": "Custom Resolver",
        "subtitle": "User-defined DNS over HTTPS (DoH) URL",
        "badge": "Custom",
        "urls": [],
    },
    "off": {
        "key": "off",
        "title": "Off (System Default)",
        "subtitle": "Use default DNS provided by your ISP or device",
        "badge": "Default",
        "urls": [],
    },
}

_dns_cache: dict[str, tuple[list[str], float]] = {}
_doh_cooldown_until: float = 0.0
CACHE_TTL_SEC = 300.0
COOLDOWN_SEC = 300.0


def clear_dns_cache():
    global _doh_cooldown_until
    _dns_cache.clear()
    _doh_cooldown_until = 0.0


def resolve_doh(hostname: str, mode: str = "cloudflare", custom_url: str = "") -> list[str]:
    global _doh_cooldown_until
    host = (hostname or "").strip().lower()
    if not host:
        return []
    if mode == "off" or time.time() < _doh_cooldown_until:
        return _system_resolve(host)

    cache_key = f"{mode}:{host}"
    cached = _dns_cache.get(cache_key)
    if cached and (time.time() - cached[1]) < CACHE_TTL_SEC:
        return cached[0]

    candidates = []
    if mode == "custom":
        base = (custom_url or "").strip()
        if base:
            sep = "&" if "?" in base else "?"
            candidates.append(f"{base}{sep}name={{host}}&type=A")
    else:
        candidates = DOH_MODES.get(mode, DOH_MODES["cloudflare"])["urls"]

    for tpl in candidates:
        try:
            url = tpl.format(host=urllib.parse.quote(host))
            resp = requests.get(
                url,
                headers={"Accept": "application/dns-json", "User-Agent": "IPTVMinePro-Web-DoH/1.0"},
                timeout=3.0,
            )
            if resp.ok:
                data = resp.json()
                ips = [
                    str(ans.get("data", "")).strip()
                    for ans in data.get("Answer", [])
                    if ans.get("type") in (1, 28) and ans.get("data")
                ]
                if ips:
                    _dns_cache[cache_key] = (ips, time.time())
                    return ips
        except Exception:
            continue

    _doh_cooldown_until = time.time() + COOLDOWN_SEC
    return _system_resolve(host)


def _system_resolve(host: str) -> list[str]:
    try:
        return list({info[4][0] for info in socket.getaddrinfo(host, None)})
    except Exception:
        return []


def test_dns(mode: str, custom_url: str = "") -> dict:
    start = time.monotonic()
    if mode == "custom" and not (custom_url or "").strip():
        return {"success": False, "latency_ms": -1, "message": "Enter a Custom DoH URL first"}
    if mode == "off":
        ips = _system_resolve("google.com")
        elapsed = int((time.monotonic() - start) * 1000)
        return {"success": bool(ips), "latency_ms": elapsed, "ips": ips[:3]}

    clear_dns_cache()
    ips = resolve_doh("google.com", mode, custom_url) or resolve_doh("cloudflare.com", mode, custom_url)
    elapsed = int((time.monotonic() - start) * 1000)
    if not ips:
        return {"success": False, "latency_ms": elapsed, "ips": []}
    return {"success": True, "latency_ms": elapsed, "ips": ips[:3]}
