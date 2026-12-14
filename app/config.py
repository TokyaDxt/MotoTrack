import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "mototrack.db"


def get_db_path() -> Path:
    raw = os.environ.get("MOTOTRACK_DB_PATH")
    return Path(raw) if raw else DEFAULT_DB_PATH


def get_server_host() -> str:
    return os.environ.get("MOTOTRACK_HOST", "127.0.0.1")


def get_server_port() -> int:
    raw = os.environ.get("PORT") or os.environ.get("MOTOTRACK_PORT") or "8000"
    try:
        return int(raw)
    except ValueError:
        return 8000
