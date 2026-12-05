from .pages import bp as pages_bp
from .providers import bp as providers_bp
from .live import bp as live_bp
from .movies import bp as movies_bp
from .library import bp as library_bp
from .media import bp as media_bp
from .auth import auth_bp
from .admin import admin_bp


def register_blueprints(app):
    for blueprint in (pages_bp, auth_bp, admin_bp, providers_bp, live_bp, movies_bp, library_bp, media_bp):
        app.register_blueprint(blueprint)
