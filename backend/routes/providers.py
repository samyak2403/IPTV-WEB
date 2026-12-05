import os
import shutil
from flask import Blueprint, jsonify, request

from backend.auth import security
from backend.core import database, dns_resolver, m3u_parser, vega_runner

bp = Blueprint("providers", __name__)
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))


@bp.route("/api/health")
def api_health():
    return jsonify({
        "status": "ok",
        "app": "IPTVMine Pro Web",
        "version": "2.5.2-flask",
        "node_available": bool(shutil.which("node")),
    })


@bp.route("/api/stats")
def api_stats():
    owner = security.get_owner_key()
    return jsonify({
        "providers": len(database.list_providers(active_only=True, owner_key=owner)),
        "favorites": len(database.list_channel_favorites(owner_key=owner)),
        "history": len(database.list_watch_history(limit=100, owner_key=owner)),
        "bookmarks": len(database.list_bookmarks(owner_key=owner)),
        "extensions": len(database.get_installed_extensions(owner_key=owner)),
    })


@bp.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        for k, v in data.items():
            database.set_setting(str(k), str(v), owner_key=owner)
        if "dns_mode" in data or "custom_doh_url" in data:
            dns_resolver.clear_dns_cache()
    return jsonify({"settings": database.get_all_settings(owner_key=owner)})


@bp.route("/api/dns", methods=["GET", "POST"])
def api_dns():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        if "mode" in data:
            database.set_setting("dns_mode", str(data["mode"]), owner_key=owner)
        if "custom_url" in data:
            database.set_setting("custom_doh_url", str(data["custom_url"]), owner_key=owner)
        dns_resolver.clear_dns_cache()
    return jsonify({
        "mode": database.get_setting("dns_mode", "cloudflare", owner_key=owner),
        "custom_url": database.get_setting("custom_doh_url", "", owner_key=owner),
        "modes": list(dns_resolver.DOH_MODES.values()),
    })


@bp.route("/api/dns/test", methods=["POST"])
def api_dns_test():
    owner = security.get_owner_key()
    data = request.get_json(silent=True) or {}
    mode = data.get("mode") or database.get_setting("dns_mode", "cloudflare", owner_key=owner)
    custom_url = data.get("custom_url") or database.get_setting("custom_doh_url", "", owner_key=owner)
    return jsonify(dns_resolver.test_dns(mode, custom_url))


@bp.route("/api/providers", methods=["GET", "POST"])
def api_providers():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        url = (data.get("url") or "").strip()
        if not url:
            return jsonify({"error": "Provider URL is required"}), 400
        name = (data.get("name") or "").strip() or url.rsplit("/", 1)[-1] or "Provider"
        ptype = (data.get("type") or "").strip().upper()
        if not ptype:
            low = url.lower()
            if any(ext in low for ext in (".m3u", ".m3u8", "playlist", "iptv")):
                ptype = "IPTV"
            elif any(ext in low for ext in (".mp4", ".mkv", ".webm", ".ts")):
                ptype = "VIDEO"
            else:
                ptype = "VEGA"
        prov = database.add_provider(name=name, url=url, provider_type=ptype, user_agent=data.get("user_agent", ""), owner_key=owner)
        m3u_parser.clear_playlist_cache()
        vega_runner.clear_api_cache()
        return jsonify({"provider": prov}), 201

    ptype = request.args.get("type")
    return jsonify({"providers": database.list_providers(provider_type=ptype, owner_key=owner)})


@bp.route("/api/providers/<int:provider_id>", methods=["PATCH", "DELETE"])
def api_provider_detail(provider_id: int):
    owner = security.get_owner_key()
    if request.method == "DELETE":
        ok = database.delete_provider(provider_id, owner_key=owner)
        m3u_parser.clear_playlist_cache()
        vega_runner.clear_api_cache()
        return jsonify({"deleted": ok})
    data = request.get_json(silent=True) or {}
    updated = database.update_provider(provider_id, data, owner_key=owner)
    m3u_parser.clear_playlist_cache()
    vega_runner.clear_api_cache()
    if not updated:
        return jsonify({"error": "Provider not found"}), 404
    return jsonify({"provider": updated})


@bp.route("/api/providers/upload-m3u", methods=["POST"])
def api_upload_m3u():
    f = request.files.get("file")
    name = (request.form.get("name") or "").strip()
    if not f or not f.filename:
        return jsonify({"error": "Select an .m3u or .m3u8 file"}), 400
    upload_dir = os.path.join(PROJECT_ROOT, "uploads")
    os.makedirs(upload_dir, exist_ok=True)
    safe_name = "".join(c if c.isalnum() or c in "._-" else "_" for c in f.filename)
    saved_path = os.path.join(upload_dir, safe_name)
    f.save(saved_path)
    prov = database.add_provider(name=name or safe_name, url=f"file://{saved_path}", provider_type="IPTV", owner_key=security.get_owner_key())
    m3u_parser.clear_playlist_cache()
    return jsonify({"provider": prov}), 201


@bp.route("/api/extensions", methods=["GET", "POST"])
def api_extensions():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        value = (data.get("value") or "").strip()
        if not value:
            return jsonify({"error": "Extension value is required"}), 400
        installed = bool(data.get("installed", True))
        display_name = (data.get("display_name") or "").strip()
        database.set_extension_installed(value, installed, display_name, owner_key=owner)
        vega_runner.clear_api_cache()
        return jsonify({"installed": database.get_installed_extensions(owner_key=owner)})

    vega_providers = database.list_providers(provider_type="VEGA", active_only=True, owner_key=owner)
    selected_url = request.args.get("provider_url") or database.get_setting("selected_vega_provider", "", owner_key=owner)
    if not selected_url and vega_providers:
        selected_url = vega_providers[0]["url"]

    installed_set = set(database.get_installed_extensions(owner_key=owner))
    manifest = []
    error = None
    if selected_url:
        try:
            manifest = vega_runner.fetch_manifest(selected_url, force_refresh=request.args.get("refresh") == "1")
        except Exception as exc:
            error = str(exc)

    for item in manifest:
        item["installed"] = item["value"] in installed_set

    return jsonify({
        "provider_url": selected_url,
        "providers": vega_providers,
        "installed_values": list(installed_set),
        "extensions": manifest,
        "error": error,
    })


@bp.route("/api/backup/export")
def api_backup_export():
    return jsonify(database.export_backup(owner_key=security.get_owner_key()))


@bp.route("/api/backup/import", methods=["POST"])
def api_backup_import():
    data = request.get_json(silent=True) or {}
    counts = database.import_backup(data, owner_key=security.get_owner_key())
    m3u_parser.clear_playlist_cache()
    vega_runner.clear_api_cache()
    return jsonify({"imported": counts})
