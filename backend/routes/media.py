import json
import re
import urllib.parse
import requests
from requests.adapters import HTTPAdapter
from flask import Blueprint, Response, jsonify, request, stream_with_context

from backend.core import remote_zip, subtitles

bp = Blueprint("media", __name__)

_proxy_session = requests.Session()
_proxy_adapter = HTTPAdapter(pool_connections=16, pool_maxsize=32)
_proxy_session.mount("http://", _proxy_adapter)
_proxy_session.mount("https://", _proxy_adapter)

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _sanitize_filename(raw_name: str, fallback: str = "video") -> str:
    cleaned = re.sub(r'[\x00-\x1f\x7f\\/:*?"<>|]+', "_", str(raw_name or "")).strip(" ._")
    return cleaned or fallback


def _content_disposition_attachment(filename: str, fallback_stem: str = "video") -> str:
    safe_utf8 = _sanitize_filename(filename, fallback_stem)
    dot = safe_utf8.rfind(".")
    stem, ext = (safe_utf8[:dot], safe_utf8[dot:]) if dot > 0 else (safe_utf8, "")
    ascii_stem = (
        stem.replace("\u2022", "-")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    ascii_stem = re.sub(r"\s{2,}", " ", ascii_stem).strip(" ._-") or fallback_stem
    ascii_ext = ext.encode("ascii", "ignore").decode("ascii")
    ascii_name = f"{ascii_stem}{ascii_ext}"
    encoded_utf8 = urllib.parse.quote(safe_utf8, safe="")
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{encoded_utf8}"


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
    safe_base = _sanitize_filename(raw_name, "video")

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

    if not upstream.ok:
        status = upstream.status_code
        upstream.close()
        return jsonify({"error": f"Upstream returned HTTP {status}"}), 502

    ct = (upstream.headers.get("Content-Type") or "application/octet-stream").lower()
    final_low = (upstream.url or target_url).lower().split("?")[0]
    up_cd = (upstream.headers.get("Content-Disposition") or "").lower()
    ext = ""
    for candidate in (".mp4", ".mkv", ".webm", ".m4v", ".ts", ".avi", ".m3u8", ".zip"):
        if final_low.endswith(candidate) or candidate in up_cd:
            ext = candidate
            break
    if not ext:
        if "matroska" in ct:
            ext = ".mkv"
        elif "webm" in ct:
            ext = ".webm"
        elif "mpegurl" in ct:
            ext = ".m3u8"
        elif "zip" in ct:
            ext = ".zip"
        else:
            ext = ".mp4"
    filename = safe_base if safe_base.lower().endswith(ext) else f"{safe_base}{ext}"

    resp_headers = {
        "Content-Type": upstream.headers.get("Content-Type", "application/octet-stream"),
        "Content-Disposition": _content_disposition_attachment(filename, "video"),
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


@bp.route("/api/zip/inspect", methods=["POST", "GET"])
def api_zip_inspect():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        url = (data.get("url") or "").strip()
        headers = data.get("headers") or {}
    else:
        url = (request.args.get("url") or "").strip()
        headers = {}
    if not url.lower().startswith(("http://", "https://")):
        return jsonify({"error": "Invalid ZIP URL"}), 400
    try:
        entries = remote_zip.list_remote_zip_videos(url, headers=headers)
        hdr_param = f"&headers={urllib.parse.quote(json.dumps(headers))}" if headers else ""
        out = []
        for e in entries:
            enc_u = urllib.parse.quote(url, safe="")
            enc_e = urllib.parse.quote(e["entry"], safe="")
            out.append({
                **e,
                "stream_url": f"/api/zip/stream?url={enc_u}&entry={enc_e}{hdr_param}",
                "download_url": f"/api/zip/stream?url={enc_u}&entry={enc_e}&download=1{hdr_param}",
            })
        return jsonify({"entries": out, "count": len(out)})
    except Exception as exc:
        return jsonify({"entries": [], "error": str(exc)}), 502


@bp.route("/api/zip/stream", methods=["GET", "HEAD"])
def api_zip_stream():
    url = (request.args.get("url") or "").strip()
    entry_name = (request.args.get("entry") or "").strip()
    as_download = request.args.get("download") == "1"
    do_transcode = request.args.get("transcode") == "1"
    start_sec = max(0.0, float(request.args.get("start", "0") or 0))
    if not url.lower().startswith(("http://", "https://")) or not entry_name:
        return jsonify({"error": "url and entry are required"}), 400

    hdrs = {"User-Agent": CHROME_UA, "Accept": "*/*"}
    raw_hdrs = request.args.get("headers")
    if raw_hdrs:
        try:
            parsed = json.loads(raw_hdrs)
            if isinstance(parsed, dict):
                for k, v in parsed.items():
                    if k and v:
                        hdrs[str(k)] = str(v)
        except Exception:
            pass

    try:
        entries = remote_zip.list_remote_zip_videos(url, headers=hdrs)
    except Exception as exc:
        return jsonify({"error": f"Failed to read remote ZIP: {exc}"}), 502

    target = next((e for e in entries if e["entry"] == entry_name), None)
    if not target:
        return jsonify({"error": "Episode not found inside remote ZIP"}), 404

    file_size = int(target["size"])
    mime = remote_zip.guess_video_mime(target["filename"])
    safe_fname = _sanitize_filename(target["filename"], "episode.mkv")

    base_headers = {
        "Content-Type": mime,
        "Accept-Ranges": "bytes",
        "Access-Control-Allow-Origin": "*",
    }
    if as_download:
        base_headers["Content-Disposition"] = _content_disposition_attachment(safe_fname, "episode")

    if request.method == "HEAD":
        base_headers["Content-Length"] = str(file_size)
        return Response(status=200, headers=base_headers)

    # Optional on-the-fly ffmpeg remux/transcode to fragmented MP4+AAC for HEVC/AC3 MKV streams in browsers
    if do_transcode and not as_download and target.get("stored") and target.get("data_offset", -1) >= 0:
        import shutil as _shutil, subprocess as _sp
        ffmpeg_bin = _shutil.which("ffmpeg")
        if ffmpeg_bin:
            data_offset = int(target["data_offset"])
            up_hdrs = dict(hdrs)
            up_hdrs["Range"] = f"bytes={data_offset}-{data_offset + file_size - 1}"
            upstream = _proxy_session.get(url, headers=up_hdrs, stream=True, timeout=25, allow_redirects=True)
            cmd = [
                ffmpeg_bin, "-loglevel", "error", "-i", "pipe:0",
                *(["-ss", f"{start_sec:.2f}"] if start_sec > 0.5 else []),
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "24", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-ac", "2", "-b:a", "128k",
                "-movflags", "frag_keyframe+empty_moov+faststart",
                "-f", "mp4", "pipe:1",
            ]
            proc = _sp.Popen(cmd, stdin=_sp.PIPE, stdout=_sp.PIPE, stderr=_sp.DEVNULL)

            import threading as _th
            def _feed():
                try:
                    for chunk in upstream.iter_content(chunk_size=65536):
                        if not chunk or proc.poll() is not None:
                            break
                        proc.stdin.write(chunk)
                except Exception:
                    pass
                finally:
                    try: proc.stdin.close()
                    except Exception: pass
                    upstream.close()

            _th.Thread(target=_feed, daemon=True).start()

            def _gen_mp4():
                try:
                    while True:
                        out = proc.stdout.read(65536)
                        if not out:
                            break
                        yield out
                finally:
                    try: proc.kill()
                    except Exception: pass

            return Response(
                stream_with_context(_gen_mp4()),
                status=200,
                content_type="video/mp4",
                headers={"Access-Control-Allow-Origin": "*"},
            )

    # Fast zero-copy HTTP Range slicing for uncompressed ZIP_STORED video entries!
    if target.get("stored") and target.get("data_offset", -1) >= 0:
        data_offset = int(target["data_offset"])
        range_hdr = request.headers.get("Range", "")
        start, end = 0, file_size - 1
        status_code = 200
        if range_hdr.startswith("bytes="):
            m = re.match(r"bytes=(\d*)-(\d*)", range_hdr)
            if m:
                s_str, e_str = m.groups()
                if s_str:
                    start = int(s_str)
                    end = int(e_str) if e_str else file_size - 1
                elif e_str:
                    start = max(0, file_size - int(e_str))
                    end = file_size - 1
                start = max(0, min(start, file_size - 1))
                end = max(start, min(end, file_size - 1))
                status_code = 206

        length = end - start + 1
        up_hdrs = dict(hdrs)
        up_hdrs["Range"] = f"bytes={data_offset + start}-{data_offset + end}"
        upstream = _proxy_session.get(url, headers=up_hdrs, stream=True, timeout=25, allow_redirects=True)

        resp_headers = dict(base_headers)
        resp_headers["Content-Length"] = str(length)
        if status_code == 206:
            resp_headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"

        def generate():
            remaining = length
            try:
                for chunk in upstream.iter_content(chunk_size=65536):
                    if not chunk or remaining <= 0:
                        break
                    if len(chunk) > remaining:
                        yield chunk[:remaining]
                        remaining = 0
                    else:
                        yield chunk
                        remaining -= len(chunk)
            finally:
                upstream.close()

        return Response(stream_with_context(generate()), status=status_code, headers=resp_headers)

    # Fallback for compressed (ZIP_DEFLATED) entries
    import zipfile as _zf
    def gen_deflated():
        rf = remote_zip.HttpRangeFile(url, headers=hdrs, session=_proxy_session)
        with _zf.ZipFile(rf, "r") as zf:
            with zf.open(entry_name, "r") as fp:
                while True:
                    chunk = fp.read(65536)
                    if not chunk:
                        break
                    yield chunk

    return Response(stream_with_context(gen_deflated()), status=200, headers=base_headers)
