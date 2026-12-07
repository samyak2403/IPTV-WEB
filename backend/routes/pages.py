from flask import Blueprint, Response, abort, render_template
from backend.auth import asset_guard

bp = Blueprint("pages", __name__)


@bp.route("/")
@bp.route("/home")
def page_home():
    return render_template("base.html", initial_tab="home")


@bp.route("/live")
@bp.route("/tv")
def page_live_tv():
    return render_template("base.html", initial_tab="tv")


@bp.route("/movies")
def page_movies():
    return render_template("base.html", initial_tab="movies")


@bp.route("/history")
@bp.route("/bookmarks")
def page_history():
    return render_template("base.html", initial_tab="history")


@bp.route("/extensions")
def page_extensions():
    return render_template("base.html", initial_tab="extensions")


@bp.route("/settings")
def page_settings():
    return render_template("base.html", initial_tab="settings")


@bp.route("/detail")
def page_detail():
    return render_template("base.html", initial_tab="detail")


@bp.route("/search")
def page_search():
    return render_template("base.html", initial_tab="search")


@bp.route("/person")
def page_person():
    return render_template("base.html", initial_tab="person")


@bp.route("/login")
def page_login():
    return render_template("base.html", initial_tab="login")


@bp.route("/register")
def page_register():
    return render_template("base.html", initial_tab="register")


@bp.route("/verify-email")
def page_verify_email():
    return render_template("base.html", initial_tab="verify-email")


@bp.route("/admin")
def page_admin():
    return render_template("base.html", initial_tab="admin")


@bp.route("/favicon.ico")
def favicon():
    import os
    from flask import current_app, send_file

    icon_path = os.path.join(current_app.static_folder, "img", "app-icon.png")
    if os.path.isfile(icon_path):
        resp = send_file(icon_path, mimetype="image/png")
        resp.headers["Cache-Control"] = "public, max-age=86400"
        return resp
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        '<rect width="64" height="64" rx="16" fill="#00897b"/>'
        '<polygon points="24,18 48,32 24,46" fill="#ffffff"/>'
        '</svg>'
    )
    return Response(svg, status=200, mimetype="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})


@bp.route("/terms")
def page_terms():
    return render_template("base.html", initial_tab="terms")


@bp.route("/policy")
@bp.route("/privacy")
def page_policy():
    return render_template("base.html", initial_tab="policy")


@bp.route("/assets/bundle/<token>.js")
def protected_app_bundle(token: str):
    if not asset_guard.consume_js_token(token):
        abort(404)
    js_body = asset_guard.get_protected_js()
    return Response(
        js_body,
        status=200,
        mimetype="application/javascript; charset=utf-8",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, private, max-age=0",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )
