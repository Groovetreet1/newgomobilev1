"""Admin dashboard endpoints for the persistent GoMobile API key."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from app.auth import _require_admin
# gomobile_settings imports loader, which puts core/ on sys.path.
from app.gomobile_settings import clear, effective_base, effective_key, public, save

from gomobile_api import GomobileAPI, GomobileAPIError

router = APIRouter(prefix="/api/gomobile", tags=["gomobile-config"])


class ConfigBody(BaseModel):
    apiKey: str = ""
    apiBase: str = ""


@router.get("/config")
def get_config() -> dict:
    return {"ok": True, **public()}


@router.post("/config")
def set_config(body: ConfigBody, request: Request) -> dict:
    _require_admin(request)
    if not body.apiKey.strip():
        raise HTTPException(status_code=400, detail="La clé API est obligatoire.")
    save(body.apiKey, body.apiBase)
    return {"ok": True, **public()}


@router.delete("/config")
def delete_config(request: Request) -> dict:
    _require_admin(request)
    clear()
    return {"ok": True, **public()}


@router.post("/config/test")
def test_config(body: ConfigBody, request: Request) -> dict:
    """Test the submitted key, or the saved one when the field is left empty."""
    _require_admin(request)
    key = effective_key(body.apiKey)
    if not key:
        raise HTTPException(status_code=400, detail="Aucune clé API configurée.")
    api = GomobileAPI(key, effective_base(body.apiBase))
    try:
        result = api.validate_connection()
    except GomobileAPIError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    user = result.get("user", {}) if isinstance(result, dict) else {}
    name = ""
    if isinstance(user, dict):
        name = str(
            user.get("fullName") or user.get("name") or user.get("email") or ""
        )
    return {"ok": True, "user": name, "message": "Connexion GoMobile valide."}
