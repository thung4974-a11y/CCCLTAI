"""
WSGI adapter for running TourOS AI Service (FastAPI) on cPanel Setup Python App (Phusion Passenger).
Entry point: application
"""
import os
import sys

APP_DIR = os.path.dirname(os.path.abspath(__file__))
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

try:
    from a2wsgi import ASGIToWSGI
    from app.main import app as fastapi_app

    application = ASGIToWSGI(fastapi_app)
except Exception as exc:
    def application(environ, start_response):
        status = "500 Internal Server Error"
        headers = [("Content-Type", "application/json; charset=utf-8")]
        start_response(status, headers)
        msg = (
            '{"ok":false,"error":"Failed to start TourOS AI WSGI app: '
            + str(exc).replace('"', "'")
            + '. Ensure a2wsgi and requirements.txt are installed in cPanel Python App."}'
        )
        return [msg.encode("utf-8")]
