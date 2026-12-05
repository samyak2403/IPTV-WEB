import os
from app import app

if __name__ == "__main__":
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "25081"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"IPTVMine Pro Web running at http://localhost:{port} (LAN: http://{host}:{port})")
    app.run(host=host, port=port, debug=debug, threaded=True)
