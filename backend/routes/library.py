from flask import Blueprint, jsonify, request

from backend.auth import security
from backend.core import database

bp = Blueprint("library", __name__)


@bp.route("/api/history", methods=["GET", "POST", "DELETE"])
def api_history():
    owner = security.get_owner_key()
    if request.method == "POST":
        item = database.upsert_watch_history(request.get_json(silent=True) or {}, owner_key=owner)
        return jsonify({"item": item})
    if request.method == "DELETE":
        item_id = request.args.get("id", type=int)
        database.clear_watch_history(item_id, owner_key=owner)
        return jsonify({"cleared": True})
    return jsonify({"history": database.list_watch_history(owner_key=owner)})


@bp.route("/api/bookmarks", methods=["GET", "POST"])
def api_bookmarks():
    owner = security.get_owner_key()
    if request.method == "POST":
        return jsonify(database.toggle_bookmark(request.get_json(silent=True) or {}, owner_key=owner))
    return jsonify({"bookmarks": database.list_bookmarks(owner_key=owner)})
