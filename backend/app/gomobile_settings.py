"""Persistent GoMobile API credentials configured from the admin dashboard.

The key lives in backend/storage/gomobile_settings.json (excluded from git,
mounted as a persistent volume in production). It is never written to logs.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path

from app.loader import BACKEND_DIR

STORAGE_DIR = BACKEND_DIR / "storage"
SETTINGS_FILE = STORAGE_DIR / "gomobile_settings.json"
DEFAULT_API_BASE = "https://api.gomobile.ma/api"


def load() -> dict:
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            data = {}
    except (OSError, ValueError):
        data = {}
    return {
        "apiKey": str(data.get("apiKey") or "").strip(),
        "apiBase": str(data.get("apiBase") or "").strip() or DEFAULT_API_BASE,
        "updatedAt": int(data.get("updatedAt") or 0),
    }


def save(api_key: str, api_base: str = "") -> dict:
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "apiKey": str(api_key or "").strip(),
        "apiBase": str(api_base or "").strip() or DEFAULT_API_BASE,
        "updatedAt": int(time.time()),
    }
    SETTINGS_FILE.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    try:
        os.chmod(SETTINGS_FILE, 0o600)
    except OSError:
        pass
    return payload


def clear() -> None:
    try:
        SETTINGS_FILE.unlink()
    except OSError:
        pass


def public() -> dict:
    """Safe summary + in-memory key for the authenticated React client."""
    settings = load()
    key = settings["apiKey"]
    if not key:
        masked = ""
    elif len(key) > 10:
        masked = f"{key[:4]}…{key[-4:]}"
    else:
        masked = "****"
    return {
        "configured": bool(key),
        "apiKey": key,
        "apiBase": settings["apiBase"],
        "updatedAt": settings["updatedAt"],
        "maskedKey": masked,
    }


def effective_key(raw: object) -> str:
    value = str(raw or "").strip()
    return value or load()["apiKey"]


def effective_base(raw: object) -> str:
    value = str(raw or "").strip()
    return value or load()["apiBase"] or DEFAULT_API_BASE
