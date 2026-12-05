import json
import os
import re
import shutil
import subprocess
import time
import requests

from . import database
from .stream_selector import filter_and_rank_playable

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_EXEC_SCRIPT = os.path.join(os.path.dirname(__file__), "vega_exec.mjs")
_file_cache: dict[str, tuple[str, float]] = {}
_base_urls_cache: dict[str, str] = {}
_base_urls_fetched_at: float = 0.0
_manifest_cache: dict[str, tuple[list[dict], float]] = {}
_api_result_cache: dict[str, tuple[object, float]] = {}
API_CACHE_TTL = 600.0  # 10 minutes


def _cache_get(key: str, ttl: float = API_CACHE_TTL):
    entry = _api_result_cache.get(key)
    if entry and (time.time() - entry[1]) < ttl:
        return entry[0]
    return None


MAX_API_CACHE_ENTRIES = 500

def _cache_set(key: str, value):
    if value:
        if len(_api_result_cache) >= MAX_API_CACHE_ENTRIES:
            oldest_key = next(iter(_api_result_cache))
            _api_result_cache.pop(oldest_key, None)
        _api_result_cache[key] = (value, time.time())
    return value


def clear_api_cache():
    _api_result_cache.clear()

FILE_TTL = 6 * 3600.0
BASE_URL_TTL = 900.0
MANIFEST_TTL = 600.0


def resolve_vega_repo_url(raw: str, default_author: str = "vega-org") -> str:
    """Exact Python port of Android VegaCookieUtils.resolveVegaRepoUrl."""
    import urllib.parse

    trimmed = (raw or "").strip().rstrip("/")
    if not trimmed:
        return ""

    low = trimmed.lower()
    if not low.startswith(("http://", "https://")):
        if low.startswith((
            "github.com/",
            "raw.githubusercontent.com/",
            "codeberg.org/",
            "gitlab.com/",
            "bitbucket.org/",
        )):
            trimmed = "https://" + trimmed
            low = trimmed.lower()

    def normalize_author(author: str) -> str:
        return default_author if author.lower() == "vega" else author

    if low.startswith(("http://", "https://")):
        parsed = urllib.parse.urlparse(trimmed)
        host = (parsed.hostname or "").lower().removeprefix("www.")
        segments = [seg for seg in (parsed.path or "").split("/") if seg]
        if segments and segments[-1].lower() == "manifest.json":
            segments.pop()

        if host == "github.com" and len(segments) >= 2:
            owner = normalize_author(segments[0])
            repo = segments[1].removesuffix(".git")
            branch = segments[3] if (len(segments) >= 4 and segments[2] in ("tree", "blob")) else "main"
            return f"https://raw.githubusercontent.com/{owner}/{repo}/refs/heads/{branch}"

        if host == "raw.githubusercontent.com" and len(segments) >= 3:
            owner = normalize_author(segments[0])
            repo = segments[1]
            rest = segments[2:]
            if len(rest) >= 3 and rest[0] == "refs" and rest[1] == "heads":
                return f"https://raw.githubusercontent.com/{owner}/{repo}/refs/heads/{'/'.join(rest[2:])}"
            return f"https://raw.githubusercontent.com/{owner}/{repo}/{'/'.join(rest)}"

        if host == "codeberg.org" and len(segments) >= 2:
            owner, repo = segments[0], segments[1].removesuffix(".git")
            branch = segments[4] if (len(segments) >= 5 and segments[2] in ("raw", "src") and segments[3] == "branch") else "main"
            return f"https://codeberg.org/{owner}/{repo}/raw/branch/{branch}"

        if host == "gitlab.com" and len(segments) >= 2:
            owner, repo = segments[0], segments[1].removesuffix(".git")
            branch = segments[4] if (len(segments) >= 5 and segments[2] == "-" and segments[3] in ("raw", "tree", "blob")) else "main"
            return f"https://gitlab.com/{owner}/{repo}/-/raw/{branch}"

        if host == "bitbucket.org" and len(segments) >= 2:
            owner, repo = segments[0], segments[1].removesuffix(".git")
            branch = segments[3] if (len(segments) >= 4 and segments[2] in ("raw", "src")) else "main"
            return f"https://bitbucket.org/{owner}/{repo}/raw/{branch}"

        clean = trimmed.split("?")[0].split("#")[0]
        if clean.lower().endswith("/manifest.json"):
            clean = clean[:-len("/manifest.json")]
        return clean.rstrip("/")

    # Handle shorthand: "vega-org", "@vega-org", "vega", "@vega", or "owner/repo"
    shorthand = trimmed.lstrip("@").strip()
    if "/" in shorthand:
        parts = [p for p in shorthand.split("/") if p]
        if len(parts) >= 2:
            owner = normalize_author(parts[0])
            repo = parts[1].removesuffix(".git")
            return f"https://raw.githubusercontent.com/{owner}/{repo}/refs/heads/main"
    clean_author = normalize_author(shorthand)
    return f"https://raw.githubusercontent.com/{clean_author}/vega-providers/refs/heads/main"


def to_jsdelivr_mirror(raw_github_url: str) -> str | None:
    m = re.match(
        r"^https?://raw\.githubusercontent\.com/([^/]+)/([^/]+)/(?:refs/heads/)?([^/]+)/?$",
        (raw_github_url or "").strip().rstrip("/"),
        re.I,
    )
    if not m:
        return None
    owner, repo, branch = m.groups()
    return f"https://cdn.jsdelivr.net/gh/{owner}/{repo}@{branch}"


def build_repo_urls(repo_url: str) -> list[str]:
    resolved = resolve_vega_repo_url(repo_url)
    if not resolved:
        return []
    clean_root = resolved.rsplit("/", 1)[0] if resolved.lower().split("?")[0].endswith(".json") else resolved
    out = []
    for candidate in (clean_root, to_jsdelivr_mirror(clean_root)):
        if candidate and candidate not in out:
            out.append(candidate)
    return out


def _http_get_text(url: str, timeout: float = 15.0) -> str:
    now = time.time()
    cached = _file_cache.get(url)
    if cached and (now - cached[1]) < FILE_TTL:
        return cached[0]
    resp = requests.get(url, headers={"User-Agent": CHROME_UA, "Accept": "*/*"}, timeout=timeout)
    resp.raise_for_status()
    resp.encoding = "utf-8"
    text = resp.text
    if text.strip():
        _file_cache[url] = (text, now)
    return text


def ensure_base_urls(repo_url: str = "") -> dict[str, str]:
    global _base_urls_fetched_at
    now = time.time()
    if _base_urls_cache and (now - _base_urls_fetched_at) < BASE_URL_TTL:
        return dict(_base_urls_cache)

    vega_urls = []
    if repo_url:
        vega_urls.append(repo_url)
    for p in database.list_providers(provider_type="VEGA", active_only=True):
        if p["url"] not in vega_urls:
            vega_urls.append(p["url"])

    sources = []
    for raw in vega_urls:
        low = raw.lower().split("?")[0]
        if low.endswith(".json"):
            sources.append(raw)
        else:
            for root in build_repo_urls(raw):
                for fname in ("urls.json", "modflix.json", "movies.json"):
                    sources.append(f"{root}/{fname}")

    for src in sources:
        try:
            text = _http_get_text(src, timeout=10.0)
            data = json.loads(text)
            if isinstance(data, dict):
                found = 0
                for k, v in data.items():
                    if isinstance(v, dict) and v.get("url"):
                        _base_urls_cache[k] = str(v["url"]).strip()
                        if v.get("name"):
                            _base_urls_cache.setdefault(str(v["name"]).strip(), str(v["url"]).strip())
                        found += 1
                    elif isinstance(v, str) and v.startswith(("http://", "https://")):
                        _base_urls_cache[k] = v.strip()
                        found += 1
                if found:
                    _base_urls_fetched_at = now
                    break
        except Exception:
            continue

    return dict(_base_urls_cache)


def fetch_manifest(repo_url: str, force_refresh: bool = False) -> list[dict]:
    now = time.time()
    if not force_refresh and repo_url in _manifest_cache and (now - _manifest_cache[repo_url][1]) < MANIFEST_TTL:
        return _manifest_cache[repo_url][0]

    low = repo_url.lower().split("?")[0]
    urls_to_try = []
    if low.endswith(".json"):
        urls_to_try.append(repo_url)
    for root in build_repo_urls(repo_url):
        urls_to_try.append(f"{root}/manifest.json")

    last_err = None
    for u in urls_to_try:
        try:
            text = _http_get_text(u, timeout=15.0)
            data = json.loads(text)
            if isinstance(data, list) and data:
                normalized = []
                for item in data:
                    if not isinstance(item, dict) or not item.get("value"):
                        continue
                    normalized.append(
                        {
                            "value": str(item.get("value", "")),
                            "display_name": str(item.get("display_name") or item.get("name") or item.get("value")),
                            "version": str(item.get("version", "1.0")),
                            "icon": str(item.get("icon", "")),
                            "type": str(item.get("type", "global")),
                            "disabled": bool(item.get("disabled", False)),
                        }
                    )
                _manifest_cache[repo_url] = (normalized, now)
                return normalized
        except Exception as exc:
            last_err = exc
            continue
    if last_err:
        raise RuntimeError(f"Failed to fetch manifest.json from {urls_to_try[0]}: {last_err}")
    return []



def _apply_android_scraper_patches(provider_value: str, mod_name: str, js: str) -> str:
    """Ports critical runtime patches from Android VegaProviderRunner.kt so Vega, HDHub4u, etc. work reliably."""
    pv = (provider_value or "").lower()
    if pv == "vega" and mod_name == "meta":
        js = js.replace(
            'let title=$("h1.post-title").text().trim();',
            'let title=$("h1.entry-title, h1.post-title, h1.title, .entry-title, h1").first().text().trim();',
        )
        js = js.replace("return list.each((index,element)=>{", "if(list){list.each((index,element)=>{")
        js = js.replace(
            "}),{title:title,synopsis:synopsis,image:image,imdbId:imdbId,type:type,linkList:links}",
            "});}return {title:title,synopsis:synopsis,image:image,imdbId:imdbId,type:type,linkList:links}",
        )
    if pv == "vega" and mod_name == "stream":
        js = js.replace(
            'if(!openWebView)throw console.log(`hubcloudExtractor: 403 Forbidden for ${link}, but openWebView solver is not available!`),error',
            "if(!openWebView){return streamLinks}",
        )
        js = js.replace(
            "if(403!==(null==(_b=error.response)?void 0:_b.status)||!openWebView)throw error",
            "if(403!==(null==(_b=error.response)?void 0:_b.status)){throw error}",
        )
        stale_prefix = 'headers.Cookie||(headers.Cookie="ext_name=ojplmecpdpgccookcobabopnaifgidhf'
        if stale_prefix in js:
            start = js.index(stale_prefix)
            end = js.find('")', start + len(stale_prefix))
            if end != -1:
                js = js[:start] + 'headers.Cookie||(headers.Cookie="")' + js[end + 2:]
    if pv in ("hdhub", "hdhub4u") and mod_name == "stream":
        target = 'redirectLinkText.match(/href="(https:\/\/hubcloud\.[^\/]+\/drive\/[^"]+)"/)[1]'
        js = js.replace(target, '(redirectLinkText.match(/href="(https:\/\/hubcloud\.[^\/]+\/drive\/[^"]+)"/)||[])[1]')
    return js

def _fetch_scraper_modules(repo_url: str, provider_value: str, module_names: list[str]) -> dict[str, str]:
    roots = build_repo_urls(repo_url)
    out: dict[str, str] = {}
    for mod in module_names:
        for root in roots:
            try:
                code = _http_get_text(f"{root}/dist/{provider_value}/{mod}.js", timeout=15.0)
                if code.strip():
                    out[mod] = _apply_android_scraper_patches(provider_value, mod, code)
                    break
            except Exception:
                continue
    return out



import platform
import tarfile
import threading

_node_install_lock = threading.Lock()
_PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
_LOCAL_NODE_DIR = os.path.join(_PROJECT_ROOT, ".node_runtime")


def _find_or_install_node() -> str | None:
    """Find system Node.js 18+ or auto-download portable Node.js 20 into .node_runtime/ (works on Python-only hosts like bot-hosting.cloud without root)."""
    # 1. Check PATH and cached local runtime
    local_bin = os.path.join(_LOCAL_NODE_DIR, "bin", "node")
    for candidate in (shutil.which("node"), local_bin, "/usr/bin/node", "/usr/local/bin/node"):
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate

    # 2. Check optional pip nodejs-bin package if installed
    try:
        import nodejs_bin  # type: ignore
        nb = getattr(nodejs_bin, "node_path", None)
        if nb and os.path.isfile(nb):
            return str(nb)
    except Exception:
        pass

    # 3. Auto-download portable Linux Node.js 20 LTS (no sudo required)
    if platform.system().lower() != "linux":
        return None

    with _node_install_lock:
        if os.path.isfile(local_bin) and os.access(local_bin, os.X_OK):
            return local_bin
        arch_raw = platform.machine().lower()
        arch = "arm64" if arch_raw in ("aarch64", "arm64") else "x64"
        ver = "v20.18.1"
        tar_name = f"node-{ver}-linux-{arch}.tar.xz"
        url = f"https://nodejs.org/dist/{ver}/{tar_name}"
        os.makedirs(_LOCAL_NODE_DIR, exist_ok=True)
        tar_path = os.path.join(_LOCAL_NODE_DIR, tar_name)
        try:
            print(f"[IPTVMine] Node.js not found on host; downloading portable {tar_name}...")
            with requests.get(url, headers={"User-Agent": CHROME_UA}, stream=True, timeout=60) as r:
                r.raise_for_status()
                with open(tar_path, "wb") as f:
                    for chunk in r.iter_content(chunk_size=131072):
                        if chunk:
                            f.write(chunk)
            with tarfile.open(tar_path, "r:xz") as tf:
                member_path = f"node-{ver}-linux-{arch}/bin/node"
                member = tf.getmember(member_path)
                os.makedirs(os.path.join(_LOCAL_NODE_DIR, "bin"), exist_ok=True)
                with tf.extractfile(member) as src_f, open(local_bin, "wb") as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
            os.chmod(local_bin, 0o755)
            print(f"[IPTVMine] Portable Node.js ready at {local_bin}")
            return local_bin
        except Exception as exc:
            print(f"[IPTVMine] Portable Node.js auto-download failed: {exc}")
            return None
        finally:
            try:
                if os.path.exists(tar_path):
                    os.remove(tar_path)
            except Exception:
                pass

def _run_node(action: str, repo_url: str, provider_value: str, module_names: list[str], params: dict | None = None):
    node_bin = _find_or_install_node()
    if not node_bin:
        raise RuntimeError("Node.js 18+ could not be found or auto-installed on this server.")

    modules = _fetch_scraper_modules(repo_url, provider_value, module_names)
    if not modules:
        raise RuntimeError(f"Could not download extension modules for '{provider_value}' from provider repository.")

    base_urls = ensure_base_urls(repo_url)
    payload = {
        "action": action,
        "providerValue": provider_value,
        "modules": modules,
        "baseUrls": base_urls,
        "params": params or {},
    }
    proc = subprocess.run(
        [node_bin, _EXEC_SCRIPT],
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
        timeout=35,
    )
    stdout = (proc.stdout or "").strip()
    if not stdout:
        raise RuntimeError(f"Vega runner produced no output (stderr: {(proc.stderr or '').strip()[:200]})")
    data = json.loads(stdout.splitlines()[-1])
    if not data.get("ok"):
        raise RuntimeError(data.get("error") or "Unknown scraper error")
    return data.get("result")


def get_catalog(repo_url: str, provider_value: str, force_refresh: bool = False, owner_key: str = "global") -> dict:
    ck = f"{owner_key}::cat::{repo_url}::{provider_value}"
    if not force_refresh:
        hit = _cache_get(ck, 900.0)
        if hit is not None:
            return hit
    res = _run_node("catalog", repo_url, provider_value, ["catalog"])
    out = res if isinstance(res, dict) else {"catalog": [], "genres": []}
    if out.get("catalog") or out.get("genres"):
        _cache_set(ck, out)
    return out


def get_posts(repo_url: str, provider_value: str, filter_str: str = "", page: int = 1, force_refresh: bool = False, owner_key: str = "global") -> list[dict]:
    actual_filter = filter_str or ""
    if not actual_filter:
        try:
            cat_res = get_catalog(repo_url, provider_value, owner_key=owner_key)
            cats = cat_res.get("catalog") or []
            if cats and isinstance(cats[0], dict) and cats[0].get("filter"):
                actual_filter = str(cats[0]["filter"])
        except Exception:
            pass
    ck = f"{owner_key}::posts::{repo_url}::{provider_value}::{actual_filter}::{page}"
    if not force_refresh:
        hit = _cache_get(ck, 600.0)
        if hit is not None:
            return hit
    res = _run_node("posts", repo_url, provider_value, ["posts", "catalog"], {"filter": actual_filter, "page": page})
    out = res if isinstance(res, list) else []
    if out:
        _cache_set(ck, out)
    return out


def search_posts(repo_url: str, provider_value: str, query: str, page: int = 1, force_refresh: bool = False, owner_key: str = "global") -> list[dict]:
    ck = f"{owner_key}::search::{repo_url}::{provider_value}::{query.strip().lower()}::{page}"
    if not force_refresh:
        hit = _cache_get(ck, 300.0)
        if hit is not None:
            return hit
    res = _run_node("search", repo_url, provider_value, ["posts"], {"query": query, "page": page})
    out = res if isinstance(res, list) else []
    if out:
        _cache_set(ck, out)
    return out


def get_meta(repo_url: str, provider_value: str, link: str, force_refresh: bool = False, owner_key: str = "global") -> dict:
    ck = f"{owner_key}::meta::{repo_url}::{provider_value}::{link}"
    if not force_refresh:
        hit = _cache_get(ck, 900.0)
        if hit is not None:
            return hit
    res = _run_node("meta", repo_url, provider_value, ["meta"], {"link": link})
    out = res if isinstance(res, dict) else {}
    if out.get("title") or out.get("linkList"):
        _cache_set(ck, out)
    return out


def get_episodes(repo_url: str, provider_value: str, url: str, force_refresh: bool = False, owner_key: str = "global") -> list[dict]:
    ck = f"{owner_key}::eps::{repo_url}::{provider_value}::{url}"
    if not force_refresh:
        hit = _cache_get(ck, 900.0)
        if hit is not None:
            return hit
    res = _run_node("episodes", repo_url, provider_value, ["episodes"], {"url": url})
    out = res if isinstance(res, list) else []
    if out:
        _cache_set(ck, out)
    return out


def get_streams(repo_url: str, provider_value: str, link: str, media_type: str = "movie", probe: bool = True) -> list[dict]:
    res = _run_node("stream", repo_url, provider_value, ["stream"], {"link": link, "type": media_type})
    streams = [s for s in (res if isinstance(res, list) else []) if isinstance(s, dict) and s.get("link")]
    if probe and streams:
        prefer_h264 = database.get_setting("prefer_h264", "true").lower() == "true"
        streams = filter_and_rank_playable(streams, prefer_h264=prefer_h264)
    return streams


def resolve_with_auto_fallback(
    repo_url: str,
    scraper_value: str,
    initial_link: str,
    media_type: str = "movie",
    meta: dict | None = None,
) -> dict:
    """
    Mirrors VegaStreamFallbackEngine:
    1. Try requested link (with dead-link probing).
    2. Try alternate mirrors/servers in meta (preferring non-10bit H.264 first).
    """
    tried = []
    # 1. Direct link
    try:
        streams = get_streams(repo_url, scraper_value, initial_link, media_type, probe=True)
        if streams:
            return {"streams": streams, "server_title": "Direct Link", "provider_value": scraper_value, "is_fallback": False}
    except Exception as exc:
        tried.append(f"Direct: {exc}")

    # 2. Other servers in meta (skip cross-episode fallback for series so Episode 8 never switches to Episode 1)
    if str(media_type or "").lower() == "series":
        return {"streams": [], "error": "No playable streams found for this episode.", "tried": tried}
    link_list = (meta or {}).get("linkList") or []
    def server_sort_key(srv):
        t = str(srv.get("title", "")).lower()
        if any(k in t for k in ("10bit", "10-bit", "hevc", "x265", "h265")):
            return 2
        if "720p" in t or "1080p" in t:
            return 0
        return 1

    for server in sorted(link_list, key=server_sort_key):
        for dl in server.get("directLinks") or []:
            dl_link = (dl.get("link") or "").strip()
            if not dl_link or dl_link == initial_link:
                continue
            try:
                streams = get_streams(repo_url, scraper_value, dl_link, dl.get("type") or media_type, probe=True)
                if streams:
                    return {
                        "streams": streams,
                        "server_title": server.get("title") or dl.get("title") or "Fallback Server",
                        "provider_value": scraper_value,
                        "is_fallback": True,
                    }
            except Exception as exc:
                tried.append(f"{server.get('title', 'Server')}: {exc}")

    return {"streams": [], "error": "No playable live streams found across servers.", "tried": tried}
