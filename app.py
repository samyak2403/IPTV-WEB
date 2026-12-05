import os
import secrets
from flask import Flask

from backend.analytics import visitor_tracker
from backend.auth import security
from backend.core import database
from backend.routes import register_blueprints


def _get_or_create_secret_key() -> str:
    env_key = os.environ.get("FLASK_SECRET_KEY", "").strip()
    if env_key:
        return env_key
    saved = database.get_setting("flask_secret_key", "")
    if saved:
        return saved
    generated = secrets.token_hex(32)
    database.set_setting("flask_secret_key", generated)
    return generated


def create_app() -> Flask:
    app = Flask(__name__, template_folder="templates", static_folder="static")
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

    register_blueprints(app)
    return app


app = create_app()
