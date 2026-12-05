from flask import Flask

from backend.core import database
from backend.routes import register_blueprints


def create_app() -> Flask:
    app = Flask(__name__, template_folder="templates", static_folder="static")
    database.init_db()
    register_blueprints(app)
    return app


app = create_app()
