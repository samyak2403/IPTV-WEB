from flask import Blueprint, jsonify, request

from backend.auth import security
from backend.core import database, m3u_parser

bp = Blueprint("live", __name__)


@bp.route("/api/channels")
def api_channels():
    owner = security.get_owner_key()
    force = request.args.get("refresh") == "1"
    group_filter = (request.args.get("group") or "").strip()
    q = (request.args.get("q") or "").strip().lower()

    iptv_providers = database.list_providers(provider_type="IPTV", active_only=True, owner_key=owner)
    all_channels = []
    errors = []
    for prov in iptv_providers:
        try:
            chs = m3u_parser.fetch_m3u_channels(
                prov["url"],
                source_name=prov["name"],
                user_agent=prov.get("user_agent", ""),
                force_refresh=force,
            )
            all_channels.extend(chs)
        except Exception as exc:
            errors.append({"provider": prov["name"], "error": str(exc)})

    hidden_urls = {h["url"] for h in database.list_hidden_channels(owner_key=owner)}
    if request.args.get("include_hidden") != "1":
        all_channels = [c for c in all_channels if c["url"] not in hidden_urls]
    groups = sorted({c["group"] for c in all_channels})
    filtered = all_channels
    if group_filter and group_filter != "All":
        filtered = [c for c in filtered if c["group"] == group_filter]
    if q:
        filtered = [c for c in filtered if q in c["name"].lower() or q in c["group"].lower()]

    return jsonify({
        "channels": filtered[:500],
        "total": len(filtered),
        "groups": groups,
        "errors": errors,
    })


@bp.route("/api/favorites", methods=["GET", "POST"])
def api_favorites():
    owner = security.get_owner_key()
    if request.method == "POST":
        return jsonify(database.toggle_channel_favorite(request.get_json(silent=True) or {}, owner_key=owner))
    return jsonify({"favorites": database.list_channel_favorites(owner_key=owner)})


@bp.route("/api/favorites/reorder", methods=["POST"])
def api_favorites_reorder():
    owner = security.get_owner_key()
    data = request.get_json(silent=True) or {}
    urls = data.get("urls") or []
    if isinstance(urls, list):
        database.reorder_channel_favorites([str(u) for u in urls], owner_key=owner)
    return jsonify({"favorites": database.list_channel_favorites(owner_key=owner)})


@bp.route("/api/custom-groups", methods=["GET", "POST"])
def api_custom_groups():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        name = (data.get("name") or "").strip()
        if not name:
            return jsonify({"error": "Group name is required"}), 400
        grp = database.create_custom_group(name, owner_key=owner)
        return jsonify({"group": grp}), 201
    return jsonify({"groups": database.list_custom_groups(owner_key=owner)})


@bp.route("/api/custom-groups/<int:group_id>", methods=["DELETE"])
def api_custom_group_delete(group_id: int):
    owner = security.get_owner_key()
    return jsonify({"deleted": database.delete_custom_group(group_id, owner_key=owner)})


@bp.route("/api/custom-groups/<int:group_id>/channels", methods=["POST"])
def api_custom_group_channels(group_id: int):
    owner = security.get_owner_key()
    data = request.get_json(silent=True) or {}
    ch = data.get("channel") or {}
    member = bool(data.get("member", True))
    return jsonify(database.set_channel_in_custom_group(group_id, ch, member=member, owner_key=owner))


@bp.route("/api/channels/hidden", methods=["GET", "POST"])
def api_hidden_channels():
    owner = security.get_owner_key()
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        url = (data.get("url") or "").strip()
        hidden = bool(data.get("hidden", True))
        name = (data.get("name") or "").strip()
        return jsonify(database.set_channel_hidden(url, hidden=hidden, name=name, owner_key=owner))
    return jsonify({"hidden": database.list_hidden_channels(owner_key=owner)})
