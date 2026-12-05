from flask import Blueprint, render_template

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


@bp.route("/settings")
def page_settings():
    return render_template("base.html", initial_tab="settings")


@bp.route("/detail")
def page_detail():
    return render_template("base.html", initial_tab="detail")
