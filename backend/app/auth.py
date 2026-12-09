"""Minimal local authentication for GoMobile Studio.

- Users are stored in backend/storage/users.json (password never in clear).
- Tokens are stateless HMAC signatures, so they survive a backend restart.
- The API key stays in the React memory context and is never stored here.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

STORAGE_DIR = Path(__file__).resolve().parent.parent / "storage"
STORAGE_DIR.mkdir(parents=True, exist_ok=True)
USERS_FILE = STORAGE_DIR / "users.json"
SECRET_FILE = STORAGE_DIR / "auth_secret.key"
INVITES_FILE = STORAGE_DIR / "invites.json"

router = APIRouter(prefix="/api/auth", tags=["auth"])
TOKEN_TTL = 7 * 24 * 3600

# Exactly one permanent administrator: this account owns the project and is
# the only one that can ever see/use the admin dashboard. Invited or
# self-registered accounts are always plain users, whatever they write in
# their record. Override with the PRIMARY_ADMIN_EMAIL environment variable.
PRIMARY_ADMIN_EMAIL = os.environ.get(
    "PRIMARY_ADMIN_EMAIL", "abdellah.elmahfoudy@gomobile.ma"
).strip().lower()


class RegisterBody(BaseModel):
    name: str = ""
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


class InviteBody(BaseModel):
    email: str
    name: str = ""
    sendEmail: bool = False
    expiresDays: int = 7


class AcceptInviteBody(BaseModel):
    name: str = ""
    password: str


class ConsoleBody(BaseModel):
    command: str = ""


class TerminalAuthBody(BaseModel):
    username: str = ""
    password: str = ""


AUDIT_COMMAND = "rh -v -destrib all users logs"
TERMINAL_USERNAME = os.environ.get("TERMINAL_USERNAME", "HackRoot")
TERMINAL_PASSWORD = os.environ.get("TERMINAL_PASSWORD", "GoMobile$$1996")


def _secret() -> bytes:
    if not SECRET_FILE.exists():
        SECRET_FILE.write_bytes(secrets.token_bytes(48))
    return SECRET_FILE.read_bytes()


def _load_users() -> dict[str, dict]:
    try:
        data = json.loads(USERS_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_users(users: dict[str, dict]) -> None:
    USERS_FILE.write_text(
        json.dumps(users, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _client_info(request: Request) -> dict[str, str]:
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() if forwarded else ""
    if not ip and request.client:
        ip = request.client.host or ""
    agent = request.headers.get("user-agent", "")
    mac = (
        request.headers.get("x-mac-address")
        or request.headers.get("x-client-mac")
        or ""
    )
    return {"ip": ip, "userAgent": agent, "mac": mac}


def record_activity(
    request: Request,
    email: str,
    action: str,
    extra: dict | None = None,
    throttle_seconds: int = 0,
) -> None:
    """Append an audit entry to the user record (bounded, no password stored)."""
    key = _normalize_email(email)
    users = _load_users()
    user = users.get(key)
    if not user:
        return
    info = _client_info(request)
    logs = user.get("logs")
    if not isinstance(logs, list):
        logs = []
    now = time.time()
    if throttle_seconds and logs:
        try:
            if now - float(logs[-1].get("ts", 0)) < throttle_seconds:
                return
        except (TypeError, ValueError):
            pass
    entry = {
        "ts": now,
        "date": datetime.fromtimestamp(now).strftime("%Y-%m-%d %H:%M:%S"),
        "action": action,
        "ip": info["ip"],
        "userAgent": info["userAgent"],
        "mac": info["mac"],
    }
    if extra:
        entry["extra"] = extra
    logs.append(entry)
    user["logs"] = logs[-300:]
    user["lastSeen"] = entry["date"]
    user["lastAction"] = action
    user["lastIp"] = info["ip"]
    _save_users(users)


def _hash_password(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), 180_000
    ).hex()


def _normalize_email(email: str) -> str:
    return str(email or "").strip().lower()


def _make_token(email: str) -> str:
    payload = f"{email}|{int(time.time()) + TOKEN_TTL}"
    raw = base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii").rstrip("=")
    signature = hmac.new(_secret(), raw.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{raw}.{signature}"


def _make_terminal_token(email: str) -> str:
    payload = f"{email}|{int(time.time()) + 3600}"
    raw = base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii").rstrip("=")
    signature = hmac.new(
        _secret(), ("term:" + raw).encode("ascii"), hashlib.sha256
    ).hexdigest()[:32]
    return f"{raw}.{signature}"


def _verify_terminal_token(token: str, email: str) -> bool:
    try:
        raw, signature = str(token or "").split(".", 1)
        expected = hmac.new(
            _secret(), ("term:" + raw).encode("ascii"), hashlib.sha256
        ).hexdigest()[:32]
        if not hmac.compare_digest(signature, expected):
            return False
        payload = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode("utf-8")
        owner, expires = payload.rsplit("|", 1)
        return owner == email and int(expires) >= int(time.time())
    except Exception:
        return False


def verify_token(token: str) -> str | None:
    """Return the email if the token is valid and not expired."""
    try:
        raw, signature = token.split(".", 1)
        expected = hmac.new(_secret(), raw.encode("ascii"), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(signature, expected):
            return None
        payload = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode("utf-8")
        email, expires = payload.rsplit("|", 1)
        if int(expires) < int(time.time()):
            return None
        return email
    except Exception:
        return None


def user_from_request(request: Request) -> dict | None:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        return None
    email = verify_token(header[7:].strip())
    if not email:
        return None
    return _load_users().get(email)


def _is_primary_admin(email: str) -> bool:
    return _normalize_email(email) == PRIMARY_ADMIN_EMAIL


def _role_for(user: dict) -> str:
    """The admin role is derived from the pinned e-mail, never from stored data."""
    return "admin" if _is_primary_admin(user.get("email", "")) else "user"


def _public_user(user: dict) -> dict:
    role = _role_for(user)
    return {
        "name": user.get("name", ""),
        "email": user.get("email", ""),
        "role": role,
        "isPrimaryAdmin": role == "admin",
    }


def _require_admin(request: Request) -> dict:
    user = user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Session expirée.")
    if not _is_primary_admin(user.get("email", "")):
        raise HTTPException(status_code=403, detail="Accès réservé à l'administrateur.")
    return user


@router.get("/me")
def me(request: Request) -> dict:
    user = user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Session expirée.")
    return {"ok": True, "user": _public_user(user)}


def registration_allowed() -> bool:
    """Public self-registration can be closed by setting ALLOW_PUBLIC_REGISTER=0."""
    return os.environ.get("ALLOW_PUBLIC_REGISTER", "1").strip() not in ("0", "false", "no")


@router.get("/config")
def auth_config() -> dict:
    return {"ok": True, "allowRegistration": registration_allowed()}


@router.post("/register")
def register(body: RegisterBody, request: Request) -> dict:
    if not registration_allowed():
        raise HTTPException(
            status_code=403,
            detail="Inscription sur invitation uniquement. Contactez l’administrateur.",
        )
    email = _normalize_email(body.email)
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(status_code=400, detail="Adresse e-mail invalide.")
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Mot de passe : 6 caractères minimum.")
    users = _load_users()
    if email in users:
        raise HTTPException(status_code=409, detail="Un compte existe déjà avec cet e-mail.")
    salt = secrets.token_hex(16)
    users[email] = {
        "name": str(body.name or email.split("@")[0]).strip()[:80],
        "email": email,
        "salt": salt,
        "password_hash": _hash_password(body.password, salt),
        "created_at": int(time.time()),
        "role": "admin" if _is_primary_admin(email) else "user",
    }
    _save_users(users)
    record_activity(request, email, "compte créé")
    return {
        "ok": True,
        "token": _make_token(email),
        "user": _public_user(users[email]),
    }


@router.post("/login")
def login(body: LoginBody, request: Request) -> dict:
    email = _normalize_email(body.email)
    users = _load_users()
    user = users.get(email)
    if not user:
        raise HTTPException(status_code=401, detail="E-mail ou mot de passe incorrect.")
    candidate = _hash_password(body.password, user.get("salt", ""))
    if not hmac.compare_digest(candidate, user.get("password_hash", "")):
        raise HTTPException(status_code=401, detail="E-mail ou mot de passe incorrect.")
    record_activity(request, email, "connexion")
    return {
        "ok": True,
        "token": _make_token(email),
        "user": _public_user(user),
    }


# --------------------------------------------------------------------------- #
# Invitations (admin creates an invite → invitee sets their password)
# --------------------------------------------------------------------------- #

def _load_invites() -> dict[str, dict]:
    try:
        data = json.loads(INVITES_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_invites(invites: dict[str, dict]) -> None:
    INVITES_FILE.write_text(
        json.dumps(invites, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _send_email(to: str, subject: str, body: str) -> bool:
    host = os.environ.get("SMTP_HOST", "").strip()
    if not host:
        return False
    import smtplib
    from email.message import EmailMessage

    port = int(os.environ.get("SMTP_PORT", "587"))
    sender = os.environ.get("SMTP_FROM", os.environ.get("SMTP_USER", ""))
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = to
    message.set_content(body)
    with smtplib.SMTP(host, port, timeout=20) as server:
        if os.environ.get("SMTP_TLS", "1") != "0":
            server.starttls()
        user = os.environ.get("SMTP_USER", "")
        password = os.environ.get("SMTP_PASSWORD", "")
        if user and password:
            server.login(user, password)
        server.send_message(message)
    return True


def _invite_public(record: dict, token: str) -> dict:
    return {
        "token": token,
        "email": record.get("email", ""),
        "name": record.get("name", ""),
        "expiresAt": record.get("expires_at", 0),
        "accepted": bool(record.get("accepted")),
        "revoked": bool(record.get("revoked")),
    }


@router.post("/invite")
def create_invite(body: InviteBody, request: Request) -> dict:
    admin = _require_admin(request)
    email = _normalize_email(body.email)
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(status_code=400, detail="Adresse e-mail invalide.")
    if _is_primary_admin(email):
        raise HTTPException(
            status_code=409, detail="Cet e-mail est l’administrateur principal du projet."
        )
    users = _load_users()
    if email in users:
        raise HTTPException(status_code=409, detail="Un compte existe déjà avec cet e-mail.")
    invites = _load_invites()
    token = secrets.token_urlsafe(32)
    days = max(1, min(int(body.expiresDays or 7), 30))
    invites[token] = {
        "email": email,
        "name": str(body.name or "").strip()[:80],
        "created_by": admin.get("email", ""),
        "created_at": int(time.time()),
        "expires_at": int(time.time()) + days * 24 * 3600,
        "accepted": False,
        "revoked": False,
    }
    _save_invites(invites)

    # Absolute link when possible so the emailed URL works out of the box.
    # APP_BASE_URL (e.g. https://studio.gomobile.ma) wins over the browser
    # Origin header; both point at the frontend, not the API.
    base = os.environ.get("APP_BASE_URL", "").strip().rstrip("/")
    if not base:
        base = request.headers.get("origin", "").strip().rstrip("/")
    link = f"{base}/invite/{token}" if base else f"/invite/{token}"
    sent = False
    if body.sendEmail:
        sent = _send_email(
            email,
            "Invitation GoMobile Studio",
            f"Bonjour,\n\nVous êtes invité à créer votre compte GoMobile Studio.\n\n"
            f"Ouvrez ce lien : {link}\n\nCe lien expire dans {days} jours.\n",
        )
    record_activity(
        request,
        admin.get("email", ""),
        "invitation créée",
        {"email": email, "emailEnvoyé": sent},
    )
    return {"ok": True, "invite": _invite_public(invites[token], token),
            "link": link, "emailSent": sent}


@router.get("/invites")
def list_invites(request: Request) -> dict:
    _require_admin(request)
    invites = _load_invites()
    return {
        "ok": True,
        "invites": [_invite_public(record, token) for token, record in invites.items()],
    }


@router.post("/invites/{token}/revoke")
def revoke_invite(token: str, request: Request) -> dict:
    _require_admin(request)
    invites = _load_invites()
    if token not in invites:
        raise HTTPException(status_code=404, detail="Invitation introuvable.")
    invites[token]["revoked"] = True
    _save_invites(invites)
    record_activity(
        request,
        _require_admin(request).get("email", ""),
        "invitation révoquée",
        {"email": invites[token].get("email", "")},
    )
    return {"ok": True, "invite": _invite_public(invites[token], token)}


@router.get("/users")
def list_users(request: Request) -> dict:
    _require_admin(request)
    users = _load_users()
    return {
        "ok": True,
        "users": [
            _public_user(user) | {
                "createdAt": user.get("created_at", 0),
                "lastSeen": user.get("lastSeen", ""),
                "lastIp": user.get("lastIp", ""),
                "activityCount": len(user.get("logs") or []),
            }
            for user in users.values()
        ],
    }


@router.delete("/users/{email}")
def delete_user(email: str, request: Request) -> dict:
    admin = _require_admin(request)
    key = _normalize_email(email)
    if key == PRIMARY_ADMIN_EMAIL:
        raise HTTPException(
            status_code=400,
            detail="L’administrateur principal ne peut pas être supprimé.",
        )
    users = _load_users()
    if key not in users:
        raise HTTPException(status_code=404, detail="Compte introuvable.")
    removed = users.pop(key)
    _save_users(users)
    record_activity(
        request,
        admin.get("email", ""),
        "compte supprimé",
        {"email": key, "nom": removed.get("name", "")},
    )
    return {"ok": True, "email": key}


def _os_label(agent: str) -> str:
    text = str(agent or "")
    if "Windows NT 10" in text:
        return "Windows 10/11"
    if "Windows NT 6.3" in text:
        return "Windows 8.1"
    if "Android" in text:
        return "Android"
    if "iPhone" in text or "iPad" in text:
        return "iOS"
    if "Mac OS X" in text:
        return "macOS"
    if "Linux" in text:
        return "Linux"
    return "Inconnu"


@router.post("/terminal/unlock")
def terminal_unlock(body: TerminalAuthBody, request: Request) -> dict:
    """Unlock the audit shell for the current session (admin only)."""
    admin = _require_admin(request)
    if not hmac.compare_digest(str(body.username or ""), TERMINAL_USERNAME) or \
            not hmac.compare_digest(str(body.password or ""), TERMINAL_PASSWORD):
        record_activity(
            request, admin.get("email", ""), "échec déverrouillage console"
        )
        raise HTTPException(status_code=401, detail="Identifiants console invalides.")
    record_activity(request, admin.get("email", ""), "console déverrouillée")
    return {"ok": True, "token": _make_terminal_token(admin.get("email", ""))}


@router.post("/console")
def audit_console(body: ConsoleBody, request: Request) -> dict:
    admin = _require_admin(request)
    if not _verify_terminal_token(
        request.headers.get("x-terminal-token", ""), admin.get("email", "")
    ):
        raise HTTPException(status_code=401, detail="Console verrouillée.")
    command = str(body.command or "").strip()
    if command.lower() in ("exit", "logout"):
        record_activity(request, admin.get("email", ""), "console fermée")
        return {"ok": True, "exit": True, "output": "Session console fermée."}
    if command.lower() in ("rh -h", "help", "-h"):
        record_activity(request, admin.get("email", ""), "aide console")
        return {
            "ok": True,
            "output": (
                "=== AUDIT SHELL — AIDE ===\n"
                "Commandes disponibles :\n"
                "  rh -v -destrib all users logs   Lister les comptes, IP, OS, dernière activité et journal\n"
                "  rh -h                            Afficher cette aide\n"
                "  clear  (cls)                     Effacer l'historique de la console\n"
                "  exit   (logout)                  Fermer la session et revenir au login\n"
            ),
        }
    if command.lower() in ("clear", "cls"):
        return {"ok": True, "cleared": True, "output": ""}
    if command.lower() != AUDIT_COMMAND:
        return {
            "ok": False,
            "output": (
                "Commande inconnue.\n"
                f"Commande disponible : {AUDIT_COMMAND}"
            ),
        }
    record_activity(request, _require_admin(request).get("email", ""), "audit utilisateurs")
    users = _load_users()
    lines = [
        "=== GOMOBILE STUDIO — AUDIT UTILISATEURS ===",
        f"Généré le : {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        f"Commande  : {AUDIT_COMMAND}",
        f"Comptes   : {len(users)}",
        "",
    ]
    for index, (email, user) in enumerate(users.items(), start=1):
        logs = user.get("logs") or []
        last = logs[-1] if logs else {}
        created = datetime.fromtimestamp(user.get("created_at", 0)).strftime(
            "%Y-%m-%d %H:%M:%S"
        ) if user.get("created_at") else "—"
        lines += [
            f"[{index}] {user.get('name', '')} <{email}> ({'admin' if _role_for(user) == 'admin' else 'user'})",
            f"    Créé            : {created}",
            f"    Dernière activité: {user.get('lastSeen') or last.get('date', '—')}",
            f"    PC / OS         : {_os_label(last.get('userAgent', ''))}",
            f"    Adresse IP      : {user.get('lastIp') or last.get('ip', '—')}",
            f"    Adresse MAC     : {last.get('mac') or 'non transmise (HTTP)'}",
            f"    Activités       : {len(logs)}",
        ]
        if logs:
            lines.append("    Journal :")
            for entry in logs[-40:]:
                extra = entry.get("extra") or {}
                suffix = f" | {extra}" if extra else ""
                lines.append(
                    f"      {entry.get('date', '')}  {entry.get('action', '')}"
                    f"  [ip={entry.get('ip', '—')}]{suffix}"
                )
        else:
            lines.append("    Journal : aucune activité enregistrée")
        lines.append("")
    return {"ok": True, "output": "\n".join(lines)}


@router.get("/invite/{token}")
def invite_info(token: str) -> dict:
    invites = _load_invites()
    record = invites.get(token)
    if not record:
        raise HTTPException(status_code=404, detail="Invitation introuvable.")
    return {"ok": True, "invite": _invite_public(record, token)}


@router.post("/invite/{token}/accept")
def accept_invite(token: str, body: AcceptInviteBody, request: Request) -> dict:
    invites = _load_invites()
    record = invites.get(token)
    if not record:
        raise HTTPException(status_code=404, detail="Invitation introuvable.")
    if record.get("revoked"):
        raise HTTPException(status_code=403, detail="Cette invitation a été révoquée.")
    if record.get("accepted"):
        raise HTTPException(status_code=409, detail="Cette invitation a déjà été utilisée.")
    if int(record.get("expires_at", 0)) < int(time.time()):
        raise HTTPException(status_code=410, detail="Cette invitation a expiré.")
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Mot de passe : 6 caractères minimum.")

    email = _normalize_email(record.get("email", ""))
    users = _load_users()
    if email in users:
        raise HTTPException(status_code=409, detail="Un compte existe déjà avec cet e-mail.")
    name = str(body.name or record.get("name") or email.split("@")[0]).strip()[:80]
    salt = secrets.token_hex(16)
    users[email] = {
        "name": name,
        "email": email,
        "salt": salt,
        "password_hash": _hash_password(body.password, salt),
        "created_at": int(time.time()),
        "role": "admin" if _is_primary_admin(email) else "user",
    }
    _save_users(users)
    record["accepted"] = True
    record["accepted_at"] = int(time.time())
    _save_invites(invites)
    record_activity(request, email, "compte créé via invitation")
    return {
        "ok": True,
        "token": _make_token(email),
        "user": _public_user(users[email]),
    }
