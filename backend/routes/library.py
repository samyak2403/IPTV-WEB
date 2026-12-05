from flask import Blueprint, jsonify, request

from backend.core import database

bp = Blueprint("library", __name__)


@bp.route("/api/history", methods=["GET", "POST", "DELETE"])
def api_history():
    if request.method == "POST":
        item = database.upsert_watch_history(request.get_json(silent=True) or {})
        return jsonify({"item": item})
    if request.method == "DELETE":
        item_id = request.args.get("id", type=int)
        database.clear_watch_history(item_id)
        return jsonify({"cleared": True})
    return jsonify({"history": database.list_watch_history()})


@bp.route("/api/bookmarks", methods=["GET", "POST"])
def api_bookmarks():
    if request.method == "POST":
        return jsonify(database.toggle_bookmark(request.get_json(silent=True) or {}))
    return jsonify({"bookmarks": database.list_bookmarks()})
