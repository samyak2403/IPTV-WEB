import json
import re
import urllib.parse
import requests
from requests.adapters import HTTPAdapter
from flask import Blueprint, Response, jsonify, request, stream_with_context

from backend.core import subtitles

bp = Blueprint("media", __name__)

_proxy_session = requests.Session()
_proxy_adapter = HTTPAdapter(pool_connections=16, pool_maxsize=32)
_proxy_session.mount("http://", _proxy_adapter)
_proxy_session.mount("https://", _proxy_adapter)

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


@bp.route("/api/proxy", methods=["GET", "HEAD"])
def api_proxy():
    target_url = (request.args.get("url") or "").strip()
    if not target_url.lower().startswith(("http://", "https://")):
        return jsonify({"error": "Invalid target URL"}), 400

    req_headers = {"User-Agent": CHROME_UA, "Accept": "*/*"}
    raw_hdrs = request.args.get("headers")
    if raw_hdrs:
        try:
            parsed_hdrs = json.loads(raw_hdrs)
            if isinstance(parsed_hdrs, dict):
                for k, v in parsed_hdrs.items():
                    if k and v:
                        req_headers[str(k)] = str(v)
        except Exception:
            pass
    if "Range" in request.headers:
        req_headers["Range"] = request.headers["Range"]

    try:
        upstream = _proxy_session.request(
            request.method, target_url, headers=req_headers, stream=True, timeout=20, allow_redirects=True
        )
    except Exception as exc:
        return jsonify({"error": f"Upstream fetch failed: {exc}"}), 502

    ct = upstream.headers.get("Content-Type", "application/octet-stream")
    is_hls = "mpegurl" in ct.lower() or target_url.lower().split("?")[0].endswith(".m3u8")

    if request.method == "HEAD":
        excluded = {"transfer-encoding", "connection", "content-encoding", "content-disposition"}
        rh = {k: v for k, v in upstream.headers.items() if k.lower() not in excluded}
        rh["Access-Control-Allow-Origin"] = "*"
        upstream.close()
        return Response(status=upstream.status_code, headers=rh)

    if is_hls and upstream.ok:
        text = upstream.text
        base_url = upstream.url
        hdr_param = f"&headers={urllib.parse.quote(raw_hdrs)}" if raw_hdrs else ""
        rewritten_lines = []
        for line in text.splitlines():
            stripped = line.strip()
            if stripped and not stripped.startswith("#"):
                abs_url = urllib.parse.urljoin(base_url, stripped)
                rewritten_lines.append(f"/api/proxy?url={urllib.parse.quote(abs_url, safe='')}{hdr_param}")
            elif stripped.startswith("#") and 'URI="' in stripped:
                def _rw_uri(m):
                    abs_u = urllib.parse.urljoin(base_url, m.group(1))
                    return f'URI="/api/proxy?url={urllib.parse.quote(abs_u, safe="")}{hdr_param}"'
                rewritten_lines.append(re.sub(r'URI="([^"]+)"', _rw_uri, line))
            else:
                rewritten_lines.append(line)
        return Response(
            "\n".join(rewritten_lines),
            status=200,
            content_type="application/vnd.apple.mpegurl",
            headers={"Access-Control-Allow-Origin": "*"},
        )

    excluded = {"transfer-encoding", "connection", "content-encoding", "content-disposition"}
    resp_headers = {k: v for k, v in upstream.headers.items() if k.lower() not in excluded}
    resp_headers["Access-Control-Allow-Origin"] = "*"
    low_url = (upstream.url or target_url).lower().split("?")[0]
    cur_ct = (resp_headers.get("Content-Type") or resp_headers.get("content-type") or "").lower()
    if not cur_ct or "octet-stream" in cur_ct:
        if low_url.endswith((".mp4", ".m4v")):
            resp_headers["Content-Type"] = "video/mp4"
        elif low_url.endswith(".webm"):
            resp_headers["Content-Type"] = "video/webm"
    if "Accept-Ranges" not in resp_headers and "accept-ranges" not in resp_headers:
        resp_headers["Accept-Ranges"] = "bytes"

    def generate():
        try:
            for chunk in upstream.iter_content(chunk_size=65536):
                if chunk:
                    yield chunk
        finally:
            upstream.close()

    return Response(stream_with_context(generate()), status=upstream.status_code, headers=resp_headers)


@bp.route("/api/subtitles/convert", methods=["POST"])
def api_subtitles_convert():
    offset_ms = 0
    raw_text = ""
    if request.files.get("file"):
        f = request.files["file"]
        offset_ms = int(request.form.get("offset_ms", "0") or 0)
        raw_bytes = f.read()
        try:
            raw_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            raw_text = raw_bytes.decode("latin-1", errors="replace")
    else:
        data = request.get_json(silent=True) or {}
        offset_ms = int(data.get("offset_ms", 0) or 0)
        if data.get("text"):
            raw_text = str(data["text"])
        elif data.get("url"):
            try:
                raw_text = subtitles.fetch_remote_subtitle(str(data["url"]))
            except Exception as exc:
                return jsonify({"error": f"Failed to fetch subtitle URL: {exc}"}), 502
        else:
            return jsonify({"error": "Provide a subtitle file, url, or text"}), 400

    vtt = subtitles.convert_to_webvtt(raw_text, offset_ms=offset_ms)
    return Response(vtt, status=200, content_type="text/vtt; charset=utf-8", headers={"Access-Control-Allow-Origin": "*"})


@bp.route("/api/download", methods=["GET"])
def api_download():
    target_url = (request.args.get("url") or "").strip()
    if not target_url.lower().startswith(("http://", "https://")):
        return jsonify({"error": "Invalid download URL"}), 400

    raw_name = (request.args.get("filename") or "video").strip()
    safe_base = re.sub(r'[\\/:*?"<>|]+', "_", raw_name).strip(" ._") or "video"

    req_headers = {"User-Agent": CHROME_UA, "Accept": "*/*"}
    raw_hdrs = request.args.get("headers")
    if raw_hdrs:
        try:
            parsed_hdrs = json.loads(raw_hdrs)
            if isinstance(parsed_hdrs, dict):
                for k, v in parsed_hdrs.items():
                    if k and v:
                        req_headers[str(k)] = str(v)
        except Exception:
            pass

    try:
        upstream = _proxy_session.get(target_url, headers=req_headers, stream=True, timeout=25, allow_redirects=True)
    except Exception as exc:
        return jsonify({"error": f"Download failed: {exc}"}), 502

    ct = (upstream.headers.get("Content-Type") or "application/octet-stream").lower()
    final_low = (upstream.url or target_url).lower().split("?")[0]
    ext = ""
    for candidate in (".mp4", ".mkv", ".webm", ".m4v", ".ts", ".avi", ".m3u8"):
        if final_low.endswith(candidate):
            ext = candidate
            break
    if not ext:
        if "matroska" in ct:
            ext = ".mkv"
        elif "webm" in ct:
            ext = ".webm"
        elif "mpegurl" in ct:
            ext = ".m3u8"
        else:
            ext = ".mp4"
    filename = safe_base if safe_base.lower().endswith(ext) else f"{safe_base}{ext}"

    resp_headers = {
        "Content-Type": upstream.headers.get("Content-Type", "application/octet-stream"),
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Access-Control-Allow-Origin": "*",
    }
    if upstream.headers.get("Content-Length"):
        resp_headers["Content-Length"] = upstream.headers["Content-Length"]

    def generate():
        try:
            for chunk in upstream.iter_content(chunk_size=65536):
                if chunk:
                    yield chunk
        finally:
            upstream.close()

    return Response(stream_with_context(generate()), status=upstream.status_code, headers=resp_headers)
