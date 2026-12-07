import os
import secrets
from flask import Flask
from werkzeug.middleware.proxy_fix import ProxyFix

from backend.analytics import visitor_tracker
from backend.auth import asset_guard, security
from backend.core import database
from backend.routes import register_blueprints
from backend.routes.errors import register_error_handlers


def _get_or_create_secret_key() -> str:
    env_key = os.environ.get("FLASK_SECRET_KEY", "").strip()
    if env_key:
        return env_key
    saved = database.get_setting("flask_secret_key", "")
    if saved:
        return saved
    generated = secrets.token_hex(32)
    database.set_setting_if_absent("flask_secret_key", generated)
    return database.get_setting("flask_secret_key", generated)


def create_app() -> Flask:
    app = Flask(__name__, template_folder="templates", static_folder="static")
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)
    database.init_db()
    security.ensure_default_admin()

    app.secret_key = _get_or_create_secret_key()
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        PERMANENT_SESSION_LIFETIME=7 * 24 * 3600,
    )

    @app.before_request
    def _track_visitor():
        visitor_tracker.record_visit_async()

    @app.after_request
    def _no_store_api(resp):
        from flask import request as _req
        if _req.path.startswith("/api/") and not _req.path.startswith(("/api/proxy", "/api/zip/stream", "/api/download")):
            resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private, max-age=0"
            resp.headers["Pragma"] = "no-cache"
            resp.headers["Vary"] = "Cookie, X-Client-Id"
        return resp

    @app.context_processor
    def _inject_js_token():
        return {"js_token": asset_guard.issue_js_token()}

    register_blueprints(app)
    register_error_handlers(app)
    return app


app = create_app()
