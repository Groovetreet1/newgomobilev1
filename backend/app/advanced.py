"""Additional endpoints that expose the remaining features of gomobile.py.

Every function called here comes from the untouched core module. No business
rule is reimplemented — we only adapt inputs/outputs for the React client.
"""

from __future__ import annotations

import base64
import csv
import io
import json
import math
import re
import uuid
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

import pandas as pd
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel

from app.auth import _require_admin
from app.gomobile_settings import effective_base, effective_key
from app.loader import BACKEND_DIR, core
from gomobile_api import (
    CANONICAL_LIST_NAMES,
    GomobileAdminAPI,
    GomobileAPI,
    GomobileAPIError,
    audience_name_for_file,
    canonical_list_name,
    clean_list_base_name,
    flow_label,
    normalize_key,
)

router = APIRouter(prefix="/api")

# Admin session cookie kept in RAM only. Never written to disk or logged.
# Cleared automatically when the backend process restarts.
_ADMIN_SESSIONS: dict[str, dict] = {}


class AdminSessionBody(BaseModel):
    sessionCookie: str = ""
    sessionId: str = ""
    organizationId: str = ""
    remember: bool = False


@router.get("/boa/admin-session")
def get_admin_session(request: Request) -> dict:
    admin = _require_admin(request)
    return {"ok": True, "session": _ADMIN_SESSIONS.get(admin.get("email", ""), {})}


@router.post("/boa/admin-session")
def save_admin_session(body: AdminSessionBody, request: Request) -> dict:
    admin = _require_admin(request)
    key = admin.get("email", "")
    if not body.remember:
        _ADMIN_SESSIONS.pop(key, None)
        return {"ok": True, "session": {}}
    session = {
        "sessionCookie": str(body.sessionCookie or "").strip(),
        "sessionId": str(body.sessionId or "").strip(),
        "organizationId": str(body.organizationId or "").strip(),
    }
    _ADMIN_SESSIONS[key] = session
    return {"ok": True, "session": session}


@router.delete("/boa/admin-session")
def clear_admin_session(request: Request) -> dict:
    admin = _require_admin(request)
    _ADMIN_SESSIONS.pop(admin.get("email", ""), None)
    return {"ok": True, "session": {}}


def _admin_base(value: str) -> str:
    """Never send admin-session calls to the public API host."""
    base = str(value or "").strip() or "https://admin.gomobile.ma/api"
    if "admin.gomobile.ma" not in base and "gomobile.ma" in base:
        return "https://admin.gomobile.ma/api"
    return base


STORAGE = BACKEND_DIR / "storage"
STORAGE.mkdir(parents=True, exist_ok=True)


# --------------------------------------------------------------------------- #
# Local helpers (kept small and independent from app.main)
# --------------------------------------------------------------------------- #

def _save(name: str, data: bytes, kind: str = "") -> dict:
    job = uuid.uuid4().hex[:10]
    folder = STORAGE / job
    folder.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r'[\\/:*?"<>|]+', "_", str(name))[:160] or "fichier"
    (folder / safe).write_bytes(data)
    return {
        "name": safe,
        "url": f"/files/{job}/{quote(safe)}",
        "size": len(data),
        "kind": kind or Path(safe).suffix.lstrip(".").lower(),
    }


def _bytes(value: Any) -> bytes:
    if isinstance(value, bytes):
        return value
    if hasattr(value, "getvalue"):
        return value.getvalue()
    if hasattr(value, "read"):
        return value.read()
    return bytes(value or b"")


def _file(upload: UploadFile) -> io.BytesIO:
    buffer = io.BytesIO(upload.file.read())
    buffer.name = upload.filename or "fichier"
    return buffer


def _json(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return None if math.isnan(value) or math.isinf(value) else value
    if isinstance(value, (datetime,)):
        return value.isoformat()
    if isinstance(value, (list, tuple)):
        return [_json(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _json(v) for k, v in value.items()}
    try:
        if bool(pd.isna(value)):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        try:
            return _json(value.item())
        except (ValueError, TypeError):
            pass
    return str(value)


def _preview(df: pd.DataFrame | None, limit: int = 10) -> dict:
    if df is None:
        return {"columns": [], "rows": []}
    return {
        "columns": [str(c) for c in df.columns],
        "rows": [
            [_json(v) for v in row]
            for row in df.head(limit).itertuples(index=False, name=None)
        ],
    }


def _fail(exc: Exception) -> HTTPException:
    return HTTPException(status_code=500, detail=str(exc) or exc.__class__.__name__)


def _api_error(exc: GomobileAPIError, status: int = 401) -> HTTPException:
    text = str(exc)
    if "Erreur réseau" in text or "Délai dépassé" in text:
        return HTTPException(
            status_code=502,
            detail=(
                "Impossible de joindre l'API GoMobile (problème réseau ou DNS) : "
                "vérifiez la connexion du serveur et l'URL de base, puis réessayez."
            ),
        )
    return HTTPException(status_code=status, detail=text)


def _audience_suggestion(filename: str) -> tuple[str, str, str]:
    """Mirror gomobile_api.audience_name_for_file: CANONICAL DDMMYYYY (once)."""
    parsed = None
    for raw in re.findall(r"(?<!\d)\d{8}(?!\d)", str(filename or "")):
        for fmt in ("%d%m%Y", "%Y%m%d"):
            try:
                parsed = datetime.strptime(raw, fmt).date()
                break
            except ValueError:
                continue
        if parsed:
            break
    parsed = parsed or datetime.now().date()
    base = canonical_list_name(clean_list_base_name(filename))
    return (
        audience_name_for_file(filename, parsed),
        base,
        parsed.strftime("%d%m%Y"),
    )


def _suggest_flow_id(audience_name: str, flows: list[dict]) -> str:
    """Replicate gomobile.py::_suggest_flow_label scoring, return flow id."""
    if not flows:
        return ""
    labels = [(flow_label(flow), flow) for flow in flows if isinstance(flow, dict)]
    if not labels:
        return ""
    target = normalize_key(audience_name)
    tokens = [tok for tok in target.split() if tok]
    if not tokens:
        return str(labels[0][1].get("id") or "")
    canonical_hits = [
        name for name in CANONICAL_LIST_NAMES
        if normalize_key(name) in target
    ]
    best_label, best_flow, best_score = labels[0][0], labels[0][1], -1
    for label, flow in labels:
        label_key = normalize_key(label)
        score = 0
        for canonical in canonical_hits:
            if normalize_key(canonical) in label_key:
                score += 100
        for token in tokens:
            if len(token) < 3:
                continue
            if token in label_key:
                score += 10
        if str(flow.get("channelType") or "") == "call":
            score += 1
        if score > best_score:
            best_label, best_flow, best_score = label, flow, score
    if best_score <= 1:
        for label, flow in labels:
            if str(flow.get("channelType") or "") == "call":
                return str(flow.get("id") or "")
        return str(labels[0][1].get("id") or "")
    return str(best_flow.get("id") or "")


# --------------------------------------------------------------------------- #
# Agency mapping (editable, persistent)
# --------------------------------------------------------------------------- #

@router.get("/agency/mapping")
def agency_mapping() -> dict:
    try:
        agencies = core["load_mapping_agences_from_file"]()
        codes = core["load_mapping_codes_agence_from_file"]()
        return {
            "ok": True,
            "agencies": agencies,
            "codes": codes,
            "agencyFile": str(core["MAPPING_AGENCES_FILE"]),
            "codesFile": str(core["CODES_AGENCE_FILE"]),
        }
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/agency/mapping")
def agency_mapping_save(payload: dict) -> dict:
    try:
        if "agencies" in payload:
            agencies = payload["agencies"]
            if not isinstance(agencies, dict):
                raise ValueError("Le mapping agences doit être un objet {code: nom}.")
            core["save_mapping_agences_to_file"](agencies)
            core["_sync_mapping_globals"](agencies)
        if "codes" in payload:
            codes = payload["codes"]
            if not isinstance(codes, list):
                raise ValueError("Le mapping codes doit être une liste.")
            core["save_mapping_codes_agence_to_file"](codes)
        return {"ok": True, "message": "Mapping enregistré"}
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/agency/mapping/reset")
def agency_mapping_reset() -> dict:
    try:
        agencies = {k: v for k, v in core["MAPPING_AGENCES_DEFAULT"].items()}
        codes = [dict(r) for r in core["CODES_AGENCE_ANCIEN_NOUVEAU_DEFAULT"]]
        core["save_mapping_agences_to_file"](agencies)
        core["_sync_mapping_globals"](agencies)
        core["save_mapping_codes_agence_to_file"](codes)
        return {"ok": True, "agencies": agencies, "codes": codes}
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/agency/mapping/import")
async def agency_mapping_import(
    file: UploadFile = File(...),
    mode: str = Form("merge"),
) -> dict:
    try:
        raw = await file.read()
        name_lower = (file.filename or "").lower()
        if name_lower.endswith(".csv"):
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError:
                text = raw.decode("latin-1")
            first_line = text.split("\n")[0] if text else ""
            sep = ";" if ";" in first_line else ("," if "," in first_line else "\t")
            df = pd.read_csv(io.StringIO(text), dtype=str, sep=sep)
        else:
            df = pd.read_excel(io.BytesIO(raw), dtype=str)
        if df.empty or len(df.columns) < 2:
            raise ValueError("Le fichier doit contenir au moins 2 colonnes : CODE et NOM.")

        # Robust CODE / NOM detection (same rules as gomobile.py).
        def _norm_col(value: Any) -> str:
            return re.sub(r"\s+", " ", str(value).strip().lower().replace("_", " "))

        cols_norm = {_norm_col(col): col for col in df.columns}
        code_names = {
            "code", "code agence", "agence code", "id",
            "code intermediaire", "code intermediate",
        }
        nom_names = {
            "nom", "nom agence", "agences", "agence", "libelle",
            "raison sociale", "nom raison sociale", "agences ",
        }
        code_col = None
        nom_col = None
        for norm, original in cols_norm.items():
            if norm in code_names:
                code_col = original
            elif norm in nom_names and nom_col is None:
                nom_col = original

        def _score_code(col: Any) -> int:
            try:
                score = 0
                for value in df[col].dropna().astype(str).head(20):
                    upper = value.strip().upper()
                    if re.search(r"(AGENT|BGD)", upper) or re.search(r"\d{4}", upper):
                        if "_" in upper or re.search(r"\d{4}", upper):
                            score += 1
                return score
            except Exception:
                return 0

        if code_col is None or nom_col is None:
            first, second = df.columns[0], df.columns[1]
            if code_col is None and nom_col is None:
                if _score_code(second) >= _score_code(first):
                    code_col, nom_col = second, first
                else:
                    code_col, nom_col = first, second
            elif code_col is None:
                candidates = [col for col in df.columns if col != nom_col]
                code_col = max(candidates, key=_score_code) if candidates else None
            else:
                candidates = [col for col in df.columns if col != code_col]
                nom_col = candidates[0] if candidates else None
        if code_col is None or nom_col is None:
            raise ValueError("Colonnes CODE / NOM introuvables dans le fichier.")

        incoming: dict[str, str] = {}
        skipped = 0
        for _, row in df.iterrows():
            raw_code = str(row[code_col]).strip().upper() if pd.notna(row[code_col]) else ""
            raw_nom = str(row[nom_col]).strip() if pd.notna(row[nom_col]) else ""
            if not raw_code or raw_code.lower() == "nan" or not raw_nom or raw_nom.lower() == "nan":
                skipped += 1
                continue
            if raw_code.isdigit():
                raw_code = f"AGENT_A{raw_code}"
            incoming[raw_code] = raw_nom
        if not incoming:
            raise ValueError("Aucune paire code/nom valide trouvée.")

        # Auto-swap when values look more like codes than keys (original check).
        swapped = False
        keys_digits = sum(1 for key in incoming if re.search(r"\d{4}", key))
        vals_digits = sum(1 for value in incoming.values() if re.search(r"\d{4}", str(value)))
        if keys_digits < len(incoming) * 0.5 and vals_digits > len(incoming) * 0.5:
            swapped = True
            fixed: dict[str, str] = {}
            for key, value in incoming.items():
                new_code = str(value).strip().upper()
                new_nom = str(key).strip()
                if new_code.isdigit():
                    new_code = f"AGENT_A{new_code}"
                fixed[new_code] = new_nom
            incoming = fixed

        if mode == "replace":
            merged = incoming
        else:
            merged = core["load_mapping_agences_from_file"]()
            merged.update(incoming)
        core["save_mapping_agences_to_file"](merged)
        core["_sync_mapping_globals"](merged)
        preview = [
            {"code": code, "nom": nom} for code, nom in list(incoming.items())[:20]
        ]
        return {
            "ok": True,
            "count": len(incoming),
            "skipped": skipped,
            "swapped": swapped,
            "columns": {"code": str(code_col), "nom": str(nom_col)},
            "preview": preview,
            "agencies": merged,
        }
    except Exception as exc:
        raise _fail(exc) from exc


@router.get("/agency/mapping/export")
def agency_mapping_export() -> Any:
    from fastapi.responses import Response
    try:
        agencies = core["load_mapping_agences_from_file"]()
        codes = core["load_mapping_codes_agence_from_file"]()
        buffer = io.BytesIO()
        with pd.ExcelWriter(buffer, engine="xlsxwriter") as writer:
            pd.DataFrame(
                [{"code": k, "nom": v} for k, v in sorted(agencies.items())]
            ).to_excel(writer, index=False, sheet_name="Agences")
            pd.DataFrame(codes).to_excel(writer, index=False, sheet_name="Codes")
        buffer.seek(0)
        return Response(
            content=buffer.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="MAPPING_AGENCES.xlsx"'},
        )
    except Exception as exc:
        raise _fail(exc) from exc


# --------------------------------------------------------------------------- #
# Agency analysis helpers
# --------------------------------------------------------------------------- #

@router.post("/agency/analyze")
async def agency_analyze(file: UploadFile = File(...)) -> dict:
    try:
        df = core["lire_fichier_agence"](_file(file))
        double, nouveau, details = core["analyser_double_code_agence"](df)
        codes = core["codes_detectes_dans_df"](df)
        missing = core["detecter_colonnes_manquantes_template_rma"](df)
        quality = core["analyser_qualite_valeurs_rma"](df, "FR")
        statut, code, message, ancien = core["verifier_mapping_codes_agence"](df)
        try:
            code_gen, nom_gen = core["extraire_code_intermediaire_pour_generation"](df)
        except Exception:
            code_gen, nom_gen = None, None
        try:
            code_det, agence, numero, raison = core[
                "detecter_agence_depuis_police_agence"
            ](df)
        except Exception:
            code_det, agence, numero, raison = None, None, None, None

        extras: dict[str, Any] = {}
        probes = (
            ("moisEcheance", core["detecter_mois_echeance_agence"], (df, "FR")),
            ("nomAgenceFromCode", core["get_nom_agence_from_code"], (str(code_gen or ""),)),
            ("colonneCat", core["trouver_colonne_cat"], (df, "echeance")),
            ("colonneSaham", core["trouver_colonne_saham"], (df, "date")),
            ("colonneMamda", core["trouver_colonne_mamda"], (df, "agence")),
            ("colonneMamdaApi", core["trouver_colonne_mamda_api"], (df, "date")),
            ("listeAgences", core["get_liste_agences_dropdown"], ()),
        )
        for key, function, arguments in probes:
            try:
                extras[key] = _json(function(*arguments))
            except Exception:
                extras[key] = None

        return {
            **extras,
            "ok": True,
            "doubleCode": bool(double),
            "nouveauCode": nouveau,
            "doubleDetails": _json(details),
            "codesDetectes": sorted(str(c) for c in codes),
            "colonnesManquantes": missing,
            "qualite": _json(quality),
            "mappingStatus": statut,
            "mappingCode": code,
            "mappingMessage": message,
            "mappingAncien": ancien,
            "codeGeneration": code_gen,
            "nomGeneration": nom_gen,
            "agenceDetectee": agence,
            "agenceCode": code_det,
            "agenceNumero": numero,
            "agenceRaison": raison,
            **_preview(df, 10),
        }
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/agency/generate-police")
def agency_generate_police(payload: dict) -> dict:
    try:
        code = str(payload.get("codeBase") or "")
        n = int(payload.get("n") or 1)
        if n < 1 or n > 10000:
            raise ValueError("Le nombre doit être entre 1 et 10000.")
        mois = payload.get("mois") or None
        annee = payload.get("annee") or None
        numbers = core["generer_numeros_police"](code, n, mois, annee)
        return {"ok": True, "numbers": numbers, "count": len(numbers)}
    except Exception as exc:
        raise _fail(exc) from exc


AGENCY_UTILITIES = (
    "normalize_phone", "is_valid_ma_number", "formater_telephone_agence",
    "formater_telephone_api", "formater_telephone_cat", "convertir_date_agence",
    "formater_echeance_saham_ddmm", "nettoyer_colonne_agence",
    "nettoyer_nom_fichier_agence", "extraire_code_from_dropdown",
    "get_nom_agence_from_code", "find_field", "find_dtmf_input",
    "normalize_to9", "extract_filename_prefix", "infer_out_prefix_from_call_filename",
    "format_today_dotted", "classifier_motif_rma",
    "est_police_scientifique_ou_vide", "_extraire_4chiffres", "_low_col",
    "_norm_agence_key", "parse_out_svi", "parse_out_report",
)


@router.post("/agency/utility")
def agency_utility(payload: dict) -> dict:
    """Call any remaining pure helper from the original script by name."""
    try:
        name = str(payload.get("function") or "")
        if name not in AGENCY_UTILITIES:
            raise ValueError(f"Fonction non autorisée : {name}")
        args = payload.get("args") or []
        kwargs = payload.get("kwargs") or {}
        if not isinstance(args, list) or not isinstance(kwargs, dict):
            raise ValueError("args doit être une liste et kwargs un objet.")
        result = core[name](*args, **kwargs)
        return {"ok": True, "function": name, "result": _json(result)}
    except Exception as exc:
        raise _fail(exc) from exc


# --------------------------------------------------------------------------- #
# BOA Report — BATCH mode
# --------------------------------------------------------------------------- #

@router.post("/boa/report/batch")
async def boa_report_batch(
    outFiles: list[UploadFile] = File(...),
    callFiles: list[UploadFile] | None = File(None),
    audioDuration: str = Form("25"),
    treatmentDate: str = Form(""),
    callSource: str = Form("files"),
    apiKey: str = Form(""),
    apiBase: str = Form(""),
    organizationId: str = Form(""),
    sessionCookie: str = Form(""),
    sessionId: str = Form(""),
    campaignIds: str = Form(""),
) -> dict:
    try:
        out_by_prefix: dict[str, dict] = {}
        for upload in outFiles:
            name = upload.filename or "OUT.txt"
            content = (await upload.read()).decode("utf-8", errors="replace")
            prefix = core["extract_filename_prefix"](name)
            out_by_prefix.setdefault(prefix, {})
            upper = name.upper()
            if "OUT_SVI" in upper:
                out_by_prefix[prefix]["SVI"] = content
            elif "OUT_REPORT" in upper:
                out_by_prefix[prefix]["REPORT"] = content

        call_by_prefix: dict[str, list[dict]] = {}
        for upload in (callFiles or []):
            name = upload.filename or "calls.csv"
            data = await upload.read()
            handle = io.BytesIO(data)
            handle.name = name
            prefix = core["infer_out_prefix_from_call_filename"](name)
            call_by_prefix[prefix] = core["load_call_records"](handle)

        ready = [
            p for p, files in out_by_prefix.items()
            if "SVI" in files and "REPORT" in files
        ]
        skipped = [p for p in out_by_prefix if p not in ready]
        if not ready:
            raise ValueError("Aucune campagne complète (OUT_SVI + OUT_REPORT) détectée.")

        campaign_matches: list[dict] = []
        admin_results: list[dict] = []
        admin_validation: dict = {"ok": None, "message": ""}
        admin_api = None
        admin_ids: dict[str, str] = {}

        if callSource in ("api", "admin"):
            cookie_clean = sessionCookie.strip()
            if cookie_clean.lower().startswith("wos_admin_session="):
                cookie_clean = cookie_clean.split("=", 1)[1].strip()

            if callSource == "admin":
                if not cookie_clean or not organizationId.strip():
                    raise ValueError("Mode admin : cookie de session et Organization ID requis.")
                admin_api = GomobileAdminAPI(
                    cookie_clean, sessionId.strip(),
                    _admin_base(apiBase),
                )
                # gomobile.py does not pre-validate: the real dashboard call is
                # the only reliable check (our probe endpoints return 404/401
                # even when generate_boa_delivery works).

            remote = []
            api = None
            resolved_key = effective_key(apiKey)
            if resolved_key:
                api = GomobileAPI(resolved_key, effective_base(apiBase))
                try:
                    remote = api.list_campaigns()
                except Exception as exc:
                    campaign_matches.append({
                        "prefix": "—", "name": "catalogue API indisponible",
                        "id": "", "status": str(exc),
                    })
            if callSource == "admin" and not remote:
                # Original fallback: admin session can list the campaigns itself.
                try:
                    remote = admin_api.list_campaigns()
                except Exception:
                    remote = []
                if not remote:
                    try:
                        payload = admin_api.get(
                            f"/admin/organizations/{organizationId.strip()}/campaigns",
                            params={"page": 1, "limit": 100},
                        )
                        if isinstance(payload, dict):
                            payload = (
                                payload.get("campaigns") or payload.get("data")
                                or payload.get("items") or payload.get("results") or []
                            )
                        remote = payload if isinstance(payload, list) else []
                    except Exception:
                        remote = []
            def _camp_date_compact(prefix: str) -> str:
                try:
                    rows = core["parse_out_report"](out_by_prefix[prefix]["REPORT"])
                    if rows:
                        return rows[0]["dateGeneration"].replace(".", "")
                except Exception:
                    pass
                return datetime.now().strftime("%Y%m%d")

            def _date_tokens(text: Any) -> set[str]:
                tokens = set(re.findall(r"\b\d{8}\b", str(text or "")))
                for token in list(tokens):
                    if re.fullmatch(r"\d{8}", token):
                        tokens.add(token[6:8] + token[4:6] + token[0:4])
                return tokens

            def _base_name(text: Any) -> str:
                key = normalize_key(str(text or ""))
                key = re.sub(r"\b\d{6,8}\b", " ", key)
                return re.sub(r"\s+", " ", key).strip()

            def _match_campaign(prefix: str) -> dict | None:
                date_compact = _camp_date_compact(prefix)
                wanted_name = core["_campaign_name_from_prefix"](prefix, date_compact)
                wanted_exact = normalize_key(wanted_name)
                wanted_base = _base_name(wanted_name)
                wanted_prefix = _base_name(prefix)
                wanted_dates = _date_tokens(wanted_name) | _date_tokens(prefix)
                items = [c for c in remote if isinstance(c, dict) and c.get("name")]

                def base_match(candidate: str) -> bool:
                    cand = _base_name(candidate)
                    if not cand:
                        return False
                    return (
                        cand == wanted_base or cand == wanted_prefix
                        or wanted_base.startswith(cand) or cand.startswith(wanted_base)
                        or wanted_prefix.startswith(cand) or cand.startswith(wanted_prefix)
                    )

                # 1) exact name including date
                for camp in items:
                    if normalize_key(camp.get("name", "")) == wanted_exact:
                        return camp
                # 2) same base + same date (never take a different date by mistake)
                if wanted_dates:
                    for camp in items:
                        name = str(camp.get("name", ""))
                        if base_match(name) and (_date_tokens(name) & wanted_dates):
                            return camp
                    for camp in items:
                        name = str(camp.get("name", ""))
                        if base_match(name) and not _date_tokens(name):
                            return camp
                    return None
                # 3) no known date -> same base, then prefix fallback
                for camp in items:
                    if base_match(str(camp.get("name", ""))):
                        return camp
                np = normalize_key(prefix)
                for camp in items:
                    cn = normalize_key(camp.get("name", ""))
                    if cn.startswith(np) or np.startswith(cn):
                        return camp
                return None

            for prefix in ready:
                camp = _match_campaign(prefix)
                campaign_id = str(camp.get("id", "")) if camp else ""
                campaign_matches.append({
                    "prefix": prefix,
                    "name": str(camp.get("name", "")) if camp else "— non trouvée —",
                    "id": campaign_id,
                    "status": "ok" if camp else "non trouvée",
                })
                if campaign_id and callSource == "api":
                    try:
                        call_by_prefix[prefix] = api.fetch_calls_export_records(
                            {"campaignId": campaign_id}
                        ) or []
                        campaign_matches[-1]["status"] = f"{len(call_by_prefix[prefix])} appels"
                    except Exception as exc:
                        campaign_matches[-1]["status"] = f"appels: {exc}"

            if callSource == "admin":
                try:
                    manual = json.loads(campaignIds) if campaignIds.strip() else {}
                    if isinstance(manual, dict):
                        admin_ids.update({str(k): str(v) for k, v in manual.items()})
                except Exception:
                    pass
                for match in campaign_matches:
                    if not match["id"] and match["prefix"] in admin_ids:
                        match["id"] = admin_ids[match["prefix"]]

        try:
            audio = float(audioDuration)
        except (TypeError, ValueError):
            audio = 25.0
        date_val = (treatmentDate or "").strip() or None
        if date_val and not re.match(r"^\d{4}\.\d{2}\.\d{2}$", date_val):
            date_val = None

        # Reference date from the first non-empty OUT_REPORT.
        ref_date = None
        for prefix in ready:
            rows = core["parse_out_report"](out_by_prefix[prefix]["REPORT"])
            if rows:
                ref_date = rows[0]["dateGeneration"].replace(".", "")
                break
        ref_date = ref_date or datetime.now().strftime("%Y%m%d")

        zip_buffer = io.BytesIO()
        campaigns: list[dict] = []
        recap_rows: list[dict] = []
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            for prefix in ready:
                files = out_by_prefix[prefix]

                if callSource == "admin" and admin_api is not None:
                    match = next(
                        (m for m in campaign_matches if m["prefix"] == prefix), {}
                    )
                    campaign_id = str(match.get("id") or "")
                    handled_dashboard = False
                    if not campaign_id:
                        admin_results.append({
                            "prefix": prefix,
                            "status": "campagne non créée sur la plateforme → IN vides",
                            "files": [],
                        })
                    else:
                        try:
                            response = admin_api.generate_boa_delivery(
                                organizationId.strip(),
                                campaign_id,
                                f"{prefix}_OUT_SVI.txt",
                                files["SVI"].encode("utf-8"),
                                f"{prefix}_OUT_REPORT.txt",
                                files["REPORT"].encode("utf-8"),
                                audio,
                            )
                            written = []
                            for item in (response.get("files") or []):
                                if not isinstance(item, dict):
                                    continue
                                fname = str(
                                    item.get("filename") or item.get("name")
                                    or item.get("fileName")
                                    or f"{prefix}_IN_{len(written) + 1}.txt"
                                )
                                # Dashboard may return "X_OUT_SVI_IN_REPORT_date.txt"
                                # — keep only the IN part, like gomobile.py.
                                fname = re.sub(r"_OUT_(SVI|REPORT)(?=_IN_)", "", fname)
                                raw = (
                                    item.get("base64") or item.get("content")
                                    or item.get("data") or ""
                                )
                                try:
                                    payload = base64.b64decode(raw)
                                except Exception:
                                    payload = str(raw).encode("utf-8")
                                zf.writestr(fname, payload)
                                written.append(fname)
                            stats = response.get("stats") or {}
                            if written:
                                handled_dashboard = True
                                admin_results.append({
                                    "prefix": prefix,
                                    "status": "ok",
                                    "files": written,
                                })
                            else:
                                admin_results.append({
                                    "prefix": prefix,
                                    "status": "dashboard sans fichiers → IN générés localement",
                                    "files": [],
                                })
                            recap_rows.append({
                                "Campagne": prefix,
                                "Campagne GoMobile": str(match.get("name") or ""),
                                "IN_SVI lignes DTMF": int(stats.get(
                                    "inSviContacts", stats.get("interactions", 0)
                                ) or 0),
                                "Appels": stats.get("totalCalls", ""),
                                "Contacts total": stats.get("contactsTotal", ""),
                                "Décrochés": stats.get("decroches", ""),
                                "Écoutes": stats.get("ecoutes", ""),
                                "Interactions (DTMF)": stats.get("interactions", ""),
                                "Source": "dashboard",
                            })
                        except Exception as exc:
                            # Same as gomobile.py: a failed dashboard call is not
                            # fatal — generate the IN locally (header only).
                            admin_results.append({
                                "prefix": prefix,
                                "status": f"dashboard indisponible → IN vides générés : {exc}",
                                "files": [],
                            })
                    if handled_dashboard:
                        continue

                svi_records = core["parse_out_svi"](files["SVI"])
                report_rows = core["parse_out_report"](files["REPORT"])
                date_compact = (
                    report_rows[0]["dateGeneration"].replace(".", "")
                    if report_rows else ref_date
                )
                result_report = core["generate_in_report"](
                    svi_records, report_rows, call_by_prefix.get(prefix, []),
                    audio, date_val, prefix, date_compact,
                )
                result_svi = core["generate_in_svi"](
                    svi_records, call_by_prefix.get(prefix, []),
                    date_compact, prefix, date_compact,
                )
                report_content = str(result_report.get("content") or "")
                svi_content = str(result_svi.get("content") or "")
                zf.writestr(
                    str(result_report.get("filename") or f"{prefix}_IN_REPORT.txt"),
                    report_content.encode("utf-8"),
                )
                zf.writestr(
                    str(result_svi.get("filename") or f"{prefix}_IN_SVI.txt"),
                    svi_content.encode("utf-8"),
                )
                stats = result_report.get("stats") or {}
                platform_name = next(
                    (m.get("name") for m in campaign_matches
                     if m.get("prefix") == prefix and m.get("name") not in ("", "— non trouvée —")),
                    core["_campaign_name_from_prefix"](prefix, date_compact),
                )
                recap_rows.append({
                    "Campagne": prefix,
                    "Campagne GoMobile": str(platform_name or ""),
                    "IN_SVI lignes DTMF": result_svi.get("recordCount", 0),
                    "Appels": stats.get("totalCalls", 0),
                    "Contacts total": stats.get("contactsTotal", 0),
                    "Décrochés": stats.get("decroches", 0),
                    "Écoutes": stats.get("ecoutes", 0),
                    "Interactions (DTMF)": stats.get("interactions", 0),
                    "Source": "local",
                })
                campaigns.append({
                    "prefix": prefix,
                    "campaignName": str(platform_name or ""),
                    "report": {
                        "filename": result_report.get("filename"),
                        "content": "\n".join(report_content.splitlines()[:40]),
                    },
                    "svi": {
                        "filename": result_svi.get("filename"),
                        "content": "\n".join(svi_content.splitlines()[:40]),
                        "recordCount": result_svi.get("recordCount", 0),
                    },
                    "stats": _json(stats),
                })

        if callSource == "admin":
            statuses = [str(item.get("status", "")) for item in admin_results]
            # A missing campaign or a failed dashboard call is handled locally:
            # the IN files are still produced (headers only), like gomobile.py.
            ok = bool(statuses) and all(
                status == "ok" or "IN" in status for status in statuses
            )
            empty = sum(
                1 for status in statuses
                if "IN vides" in status or "IN générés" in status
            )
            admin_validation = {
                "ok": ok,
                "emptyCampaigns": empty,
                "message": (
                    f"IN générés — {empty} campagne(s) vide(s) (non créée(s)/dashboard indisponible)"
                    if empty else
                    "Session admin active — génération dashboard réussie"
                ) if ok else "Génération impossible — vérifiez la clé API et le cookie",
            }

        zip_name = f"BOA_IN_FILES_{ref_date}.zip"
        return {
            "ok": True,
            "campaigns": campaigns,
            "skipped": skipped,
            "campaignMatches": campaign_matches,
            "adminResults": admin_results,
            "adminValidation": admin_validation,
            "callSource": callSource,
            "recap": {"columns": list(recap_rows[0].keys()), "rows": recap_rows},
            "files": [_save(zip_name, zip_buffer.getvalue(), "zip")],
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise _fail(exc) from exc


# --------------------------------------------------------------------------- #
# Campaigns — advanced preparation / duplicate check / multi-list run
# --------------------------------------------------------------------------- #

@router.post("/campaigns/prepare")
async def campaigns_prepare(
    files: list[UploadFile] = File(...),
    phoneColumn: str = Form("TEL_GSM"),
    clean: str = Form("true"),
) -> dict:
    try:
        prepared = []
        for upload in files:
            name = upload.filename or "liste.xlsx"
            data = await upload.read()
            out_name, out_bytes, headers, stats = core["_prepare_list_for_gomobile"](
                name, data, phoneColumn, clean=(clean.lower() != "false")
            )
            saved = _save(out_name, out_bytes, "xlsx")
            suggested, canonical, date_compact = _audience_suggestion(name)
            date_suffix = (
                f"{date_compact[0:2]}/{date_compact[2:4]}/{date_compact[4:8]}"
                if date_compact else ""
            )
            preview_df = core["_read_uploaded_dataframe"](name, data)
            prepared.append({
                "id": saved["url"].split("/")[2],
                "name": name,
                "dateSuffix": date_suffix,
                "headers": headers,
                "preview": _preview(preview_df, 6),
                "stats": _json(stats),
                "file": saved,
                "suggestedAudience": suggested,
                "canonicalName": canonical,
                "dateCompact": date_compact,
                "suggestedFlowName": canonical,
            })
        return {"ok": True, "lists": prepared}
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/prepare-from-boa")
def campaigns_prepare_from_boa(payload: dict) -> dict:
    """Prepare lists produced by AVT → APT without re-uploading them.

    The React client sends the /files/... URLs returned by /api/boa/clean;
    the original business rules are then applied by _prepare_list_for_gomobile.
    """
    try:
        items = payload.get("lists") or []
        if not isinstance(items, list) or not items:
            raise ValueError("Aucune liste AVT → APT disponible.")
        phone_column = str(payload.get("phoneColumn") or "TEL_GSM")
        clean = bool(payload.get("clean", True))

        prepared = []
        for item in items:
            url = str(item.get("url") or "")
            name = str(item.get("name") or "liste.xlsx")
            if not url.startswith("/files/"):
                raise ValueError(f"URL de fichier invalide : {url}")
            path = STORAGE / unquote(url[len("/files/"):])
            if not path.exists():
                raise ValueError(f"Fichier introuvable : {name}")
            data = path.read_bytes()

            out_name, out_bytes, headers, stats = core["_prepare_list_for_gomobile"](
                name, data, phone_column, clean
            )
            saved = _save(out_name, out_bytes, "xlsx")

            suggested, canonical, date_compact = _audience_suggestion(name)
            date_suffix = (
                f"{date_compact[0:2]}/{date_compact[2:4]}/{date_compact[4:8]}"
                if date_compact else ""
            )
            preview_df = core["_read_uploaded_dataframe"](name, data)
            prepared.append({
                "id": saved["url"].split("/")[2],
                "name": name,
                "dateSuffix": date_suffix,
                "headers": headers,
                "preview": _preview(preview_df, 6),
                "stats": _json(stats),
                "file": saved,
                "suggestedAudience": suggested,
                "canonicalName": canonical,
                "dateCompact": date_compact,
                "suggestedFlowName": canonical,
                "origin": "avt",
            })
        return {"ok": True, "lists": prepared}
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/check")
def campaigns_check(payload: dict) -> dict:
    try:
        api = GomobileAPI(
            effective_key(payload.get("apiKey", "")),
            effective_base(payload.get("apiBase")),
        )
        rows = []
        for name in payload.get("names") or []:
            name = str(name)
            try:
                audiences = api.find_audiences_by_name(name)
                campaigns = api.find_campaigns_by_name(name)
                rows.append({
                    "name": name,
                    "audiences": len(audiences),
                    "campaigns": len(campaigns),
                    "statuses": ", ".join(sorted({
                        str(c.get("status", "") or "?") for c in campaigns
                    })),
                    "error": "",
                })
            except Exception as exc:
                rows.append({
                    "name": name, "audiences": 0, "campaigns": 0,
                    "statuses": "", "error": str(exc),
                })
        return {"ok": True, "rows": rows}
    except GomobileAPIError as exc:
        raise _api_error(exc, 400) from exc
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/run")
def campaigns_run(payload: dict) -> dict:
    """Multi-list launch with the original options and an exportable report."""
    try:
        api = GomobileAPI(
            effective_key(payload.get("apiKey", "")),
            effective_base(payload.get("apiBase")),
        )
        lists = payload.get("lists") or []
        if not lists:
            raise ValueError("Aucune liste sélectionnée.")

        options = payload.get("options") or {}
        flows = api.list_flows()
        dids = api.list_available_dids()
        flow_map = {
            str(f.get("id") or f.get("flowId") or ""): f for f in flows
        }
        results: list[dict] = []
        steps: list[str] = []

        for item in lists:
            audience_name = str(item.get("audienceName") or item.get("name") or "").strip()
            file_url = str(item.get("fileUrl") or "")
            flow_id = str(item.get("flowId") or "")
            if not audience_name or not file_url or not flow_id:
                raise ValueError("Chaque liste doit avoir un nom, un fichier et un flow.")

            # Read back the prepared file from storage.
            rel = file_url.lstrip("/").split("/", 1)[1] if file_url.startswith("/files/") else ""
            path = STORAGE / rel
            if not path.exists():
                raise ValueError(f"Fichier préparé introuvable : {file_url}")
            data = path.read_bytes()

            matches = api.find_audiences_by_name(audience_name)
            audience = matches[0] if matches else None
            if audience and not options.get("allowDuplicate", False):
                audience_id = str(audience.get("id", ""))
                steps.append(f"Audience réutilisée : {audience_name}")
            else:
                audience = api.create_audience(
                    audience_name, description="GoMobile Studio — automatisation"
                )
                audience_id = str(audience.get("id", ""))
                steps.append(f"Audience créée : {audience_name}")
            if not audience_id:
                raise ValueError("ID audience manquant.")

            upload = api.upload_ingestion(path.name, data, audience_id=audience_id)
            session_id = str(
                upload.get("sessionId") or upload.get("session_id") or ""
            )
            if not session_id:
                raise ValueError("sessionId d'import manquant.")
            headers = core["parse_headers_from_bytes"](path.name, data)
            phone_col = str(item.get("phoneColumn") or "TEL_GSM")
            try:
                column = int(core["_resolve_api_column_index"](
                    upload, headers, phone_col
                ) or 0)
            except Exception:
                column = next((
                    index for index, header in enumerate(headers)
                    if str(header).strip().upper() == phone_col.upper()
                ), 0)
            validation = api.validate_ingestion(
                session_id, [{"column": column, "field": "primaryPhone"}]
            )
            validation_counts = core["_import_counts"](validation)
            # L'API GoMobile traite l'import en arrière-plan : attendre la fin
            # du job avant de lire le nombre de contacts de l'audience.
            execute_response = api.wait_for_ingestion_job(
                api.execute_ingestion(session_id)
            )

            def _count(*keys: str):
                return core["_first_count"](execute_response, *keys)

            imported = _count("importedCount", "imported", "successCount", "totalImported")
            created = _count("createdCount", "created")
            updated = _count("updatedCount", "updated")
            linked = _count("audienceLinkedCount", "linkedCount", "audienceLinked")
            if imported is None:
                imported = (created or 0) + (updated or 0) if (created is not None or updated is not None) else linked
            counts = {
                "valid": validation_counts[0],
                "invalid": validation_counts[1],
                "existing": validation_counts[2],
                "imported": imported,
                "created": created,
                "updated": updated,
                "failed": _count("failedCount", "failed"),
                "linked": linked,
            }
            steps.append(
                f"Import {audience_name} : {counts['imported']} importés · "
                f"{counts['created']} créés · {counts['failed']} échecs"
            )

            audience_after = api.get_audience(audience_id)
            contact_count = core["count_value"](
                audience_after.get("contactCount")
            ) if isinstance(audience_after, dict) else None
            counts["audienceContacts"] = contact_count

            flow = flow_map.get(flow_id)
            if flow is None:
                raise ValueError(f"Flow {flow_id} introuvable.")
            from datetime import date as _date, time as _time, timedelta
            from gomobile_api import build_campaign_payload, build_schedule, did_id, iso_datetime
            from zoneinfo import ZoneInfo

            def hour_to_time(value: Any, default: int) -> _time:
                try:
                    number = float(value)
                except (TypeError, ValueError):
                    number = default
                return _time(int(number) % 24, int(round((number - int(number)) * 60)) % 60)

            first = hour_to_time(item.get("hour", 10), 10)
            retries = [hour_to_time(v, 14) for v in (item.get("retries") or [14, 16.5])[:2]]
            second = retries[0] if len(retries) > 0 else None
            third = retries[1] if len(retries) > 1 else None
            tz = ZoneInfo("Africa/Casablanca")
            schedule_raw = str(payload.get("scheduleDate") or "").strip()
            try:
                schedule_day = datetime.strptime(schedule_raw, "%Y-%m-%d").date()
            except (TypeError, ValueError):
                schedule_day = datetime.now(tz).date()
            start_at, stop_at, retry_times = build_schedule(
                schedule_day, first, second, third,
                skip_past=bool(options.get("skipPast", True)),
                shift_past_retries=bool(options.get("shiftPastRetries", False)),
            )
            if start_at <= datetime.now(tz):
                raise ValueError(
                    f"La date de planification {schedule_day.strftime('%d/%m/%Y')} "
                    f"avec T1 à {first.strftime('%H:%M')} est déjà passée. "
                    "Choisissez une date future ou une heure plus tardive."
                )
            did_ids = [str(v) for v in (options.get("didIds") or []) if v]
            payload_campaign = build_campaign_payload(
                name=audience_name,
                description=f"GoMobile Studio — {item.get('name', '')}",
                flow=flow,
                audience_id=audience_id,
                did_ids=did_ids,
                start_at=start_at,
                stop_at=stop_at,
                retry_times=retry_times,
                timeout_ms=int(options.get("timeoutMs") or 30000),
                enable_amd=bool(options.get("enableAmd", True)),
                record_call=bool(options.get("recordCall", False)),
                retry_on_voicemail=bool(options.get("retryOnVoicemail", False)),
            )
            campaign = None
            campaign_id = ""
            status = "OK"

            if not options.get("createCampaigns", True):
                status = "OK (campagne non créée)"
                steps.append(f"Création de campagne désactivée : {audience_name}")
            else:
                existing = api.find_campaigns_by_name(audience_name)
                terminal = {"stopped", "completed", "failed"}
                blocking = [
                    camp for camp in existing
                    if str(camp.get("status", "")).lower() not in terminal
                ]
                if blocking and not options.get("allowDuplicate", False):
                    campaign_id = str(blocking[0].get("id", ""))
                    status = "Ignorée (campagne existante)"
                    steps.append(
                        f"Campagne existante réutilisée : {audience_name} ({campaign_id})"
                    )
                elif contact_count == 0 and not options.get("createEmpty", False):
                    status = "Ignorée (audience vide)"
                    steps.append(f"Audience vide : {audience_name} — campagne non créée")
                else:
                    campaign = api.create_campaign(payload_campaign)
                    campaign_id = str(
                        (campaign or {}).get("id")
                        or (campaign or {}).get("campaignId") or ""
                    )
                    if not campaign_id:
                        raise GomobileAPIError(
                            "L'API n'a pas renvoyé l'ID de la campagne créée."
                        )
                    if options.get("activate", True):
                        api.activate_campaign(campaign_id)
                        steps.append(f"Campagne activée : {audience_name} ({campaign_id})")
                    else:
                        steps.append(f"Campagne créée (non activée) : {audience_name}")

            results.append({
                "name": str(item.get("name", "")),
                "audience": audience_name,
                "audienceId": audience_id,
                "campaignId": campaign_id,
                "imported": _json(counts),
                "flow": flow_label(flow),
                "scheduleDate": schedule_day.strftime("%d/%m/%Y"),
                "startAt": iso_datetime(start_at),
                "status": status,
            })
            steps.append(
                f"Planification {audience_name} : {schedule_day.strftime('%d/%m/%Y')} "
                f"→ T1 {first.strftime('%H:%M')}"
                + (f" · T2 {second.strftime('%H:%M')}" if second else "")
                + (f" · T3 {third.strftime('%H:%M')}" if third else "")
            )

        report_rows = [{
            "Liste": r["name"],
            "Audience": r["audience"],
            "Audience ID": r["audienceId"],
            "Campagne ID": r["campaignId"],
            "Flow": r["flow"],
            "Date planification": r["scheduleDate"],
            "Départ": r["startAt"],
            "Import": str(r["imported"]),
            "Statut": r["status"],
        } for r in results]
        csv_buffer = io.StringIO()
        writer = csv.DictWriter(csv_buffer, fieldnames=list(report_rows[0].keys()))
        writer.writeheader()
        writer.writerows(report_rows)

        return {
            "ok": True,
            "results": results,
            "steps": steps,
            "report": _save("RAPPORT_CAMPAGNES.csv", csv_buffer.getvalue().encode("utf-8-sig"), "csv"),
            "message": f"{len(results)} campagne(s) traitée(s)",
        }
    except GomobileAPIError as exc:
        raise _api_error(exc, 400) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/suggest-flow")
def campaigns_suggest_flow(payload: dict) -> dict:
    """Auto-select the flow matching an audience name (original scoring logic)."""
    try:
        name = str(payload.get("audienceName") or "")
        flows = payload.get("flows") or []
        if not isinstance(flows, list):
            raise ValueError("flows doit être une liste.")
        flow_id = _suggest_flow_id(name, flows)
        label = ""
        for flow in flows:
            if isinstance(flow, dict) and str(flow.get("id") or "") == flow_id:
                label = flow_label(flow)
                break
        return {"ok": True, "flowId": flow_id, "flowLabel": label}
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/api-operation")
def campaigns_api_operation(payload: dict) -> dict:
    """Expose the remaining GomobileAPI operations from the original client."""
    try:
        action = str(payload.get("action") or "")
        api = GomobileAPI(
            effective_key(payload.get("apiKey", "")),
            effective_base(payload.get("apiBase")),
        )
        identifier = str(payload.get("id") or "")
        name = str(payload.get("name") or "")
        filters = payload.get("filters") or {}

        if action == "me":
            result = api.me()
        elif action == "get_audience":
            result = api.get_audience(identifier)
        elif action == "find_audience_by_name":
            result = api.find_audience_by_name(name)
        elif action == "list_campaigns":
            result = api.list_campaigns(str(payload.get("search") or "") or None)
        elif action == "find_campaign_by_name":
            result = api.find_campaign_by_name(name)
        elif action == "get_campaign":
            result = api.get_campaign(identifier)
        elif action == "list_calls":
            result = api.list_calls(**filters)
        elif action == "create_calls_export":
            result = api.create_calls_export(filters)
        elif action == "get_calls_export":
            result = api.get_calls_export(identifier)
        elif action == "fetch_calls_export_records":
            result = api.fetch_calls_export_records(filters)
        elif action == "dids_raw":
            result = {}
            for path in ("/dids/available", "/dids"):
                try:
                    result[path] = api.get(path, params={"page": 1, "limit": 100})
                except Exception as exc:
                    result[path] = f"error: {exc}"
        elif action == "disconnect":
            result = core["_gomobile_disconnect"]()
        else:
            raise ValueError(f"Opération inconnue : {action}")
        return {"ok": True, "action": action, "result": _json(result)}
    except GomobileAPIError as exc:
        raise _api_error(exc, 400) from exc
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/boa/admin-validate")
def boa_admin_validate(payload: dict) -> dict:
    """Check the wos_admin_session cookie before running BOA dashboard generation."""
    try:
        cookie = str(payload.get("sessionCookie") or "").strip()
        if cookie.lower().startswith("wos_admin_session="):
            cookie = cookie.split("=", 1)[1].strip()
        org = str(payload.get("organizationId") or "").strip()
        if not cookie:
            raise ValueError("Cookie de session admin manquant.")
        admin_base = _admin_base(str(payload.get("apiBase") or ""))
        admin = GomobileAdminAPI(
            cookie,
            str(payload.get("sessionId") or ""),
            admin_base,
        )
        tested: list[dict] = []
        result = None
        working = ""
        candidates = []
        if org:
            candidates.append((
                f"/admin/organizations/{org}/campaigns",
                {"page": 1, "limit": 1},
            ))
            candidates.append((f"/admin/organizations/{org}/campaigns", None))
            candidates.append((f"/organizations/{org}/campaigns", {"page": 1, "limit": 1}))
        candidates.append(("/campaigns", {"page": 1, "limit": 1}))

        for path, params in candidates:
            try:
                response = admin.get(path, params=params)
                result = response
                working = f"{path}?{params}" if params else path
                tested.append({"path": working, "status": "ok", "host": admin_base})
                break
            except GomobileAPIError as exc:
                tested.append({
                    "path": f"{path}?{params}" if params else path,
                    "status": str(exc)[:140],
                    "host": admin_base,
                })
        auth_tests: list[dict] = []
        if result is None:
            import requests as _requests
            probe_url = f"{admin_base.rstrip('/')}/campaigns"
            from urllib.parse import quote as _quote
            strategies = [
                ("cookie", {"Cookie": f"wos_admin_session={cookie}"}),
                ("cookie-urlencoded", {
                    "Cookie": f"wos_admin_session={_quote(cookie, safe='')}"
                }),
                ("bearer", {"Authorization": f"Bearer {cookie}"}),
                ("x-session-id", {"x-session-id": cookie}),
                ("cookie+x-session-id", {
                    "Cookie": f"wos_admin_session={cookie}",
                    "x-session-id": cookie,
                }),
            ]
            for label, headers in strategies:
                try:
                    response = _requests.get(
                        probe_url,
                        params={"page": 1, "limit": 1},
                        headers={
                            "Accept": "application/json",
                            "User-Agent": "GoMobile-Studio/1.0",
                            **headers,
                        },
                        timeout=20,
                    )
                    auth_tests.append({"strategy": label, "status": response.status_code})
                    if 200 <= response.status_code < 300:
                        result = response.json() if response.headers.get(
                            "content-type", ""
                        ).startswith("application/json") else {}
                        working = f"{label} → {probe_url}"
                        break
                except Exception as exc:
                    auth_tests.append({"strategy": label, "status": str(exc)[:100]})
        if result is None:
            raise GomobileAPIError(
                "Aucun endpoint admin accessible : " + " | ".join(
                    f"{t['path']} → {t['status']}" for t in tested
                )
                + " | auth: " + " | ".join(
                    f"{t['strategy']} → {t['status']}" for t in auth_tests
                )
            )
        if working.startswith("bearer"):
            admin.session.headers["Authorization"] = f"Bearer {cookie}"
        elif working.startswith("x-session-id"):
            admin.session.headers["x-session-id"] = cookie

        if isinstance(result, dict):
            items = (
                result.get("campaigns") or result.get("data")
                or result.get("items") or result.get("results") or []
            )
        else:
            items = result if isinstance(result, list) else []
        return {
            "ok": True,
            "message": "Session admin valide",
            "workingPath": working,
            "host": admin_base,
            "tested": tested,
            "authTests": auth_tests,
            "campaignsPreview": len(items) if isinstance(items, list) else 0,
        }
    except GomobileAPIError as exc:
        raise _api_error(exc, 400) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/campaigns/boa-delivery")
def campaigns_boa_delivery(payload: dict) -> dict:
    """Admin dashboard mode: generate IN files through GoMobile admin API."""
    try:
        admin = GomobileAdminAPI(
            str(payload.get("sessionCookie") or ""),
            str(payload.get("sessionId") or ""),
            _admin_base(str(payload.get("apiBase") or "")),
        )
        response = admin.generate_boa_delivery(
            str(payload.get("organizationId") or ""),
            str(payload.get("campaignId") or ""),
            str(payload.get("outSviFilename") or "OUT_SVI.txt"),
            _bytes_payload(payload.get("outSviContent")),
            str(payload.get("outReportFilename") or "OUT_REPORT.txt"),
            _bytes_payload(payload.get("outReportContent")),
            float(payload.get("audioDuration") or 25),
        )
        return {"ok": True, "response": _json(response)}
    except GomobileAPIError as exc:
        raise _api_error(exc, 400) from exc
    except Exception as exc:
        raise _fail(exc) from exc


def _bytes_payload(value: Any) -> bytes:
    if isinstance(value, str):
        return value.encode("utf-8")
    if isinstance(value, list):
        return bytes(value)
    return b""


# --------------------------------------------------------------------------- #
# RMA — Agence + Utilisateur depuis UserSI_Actifs_FINAL.xlsx via Intermediaire
# --------------------------------------------------------------------------- #

_USERSI_REFERENCE = STORAGE / "UserSI_Actifs_FINAL.xlsx"
_USERSI_REFERENCE_URL = (
    "https://raw.githubusercontent.com/Groovetreet1/newgomobilev1/main/"
    "backend/storage/UserSI_Actifs_FINAL.xlsx"
)


def _ensure_usersi_reference() -> None:
    if _USERSI_REFERENCE.exists() and _USERSI_REFERENCE.stat().st_size > 0:
        return
    try:
        import requests

        resp = requests.get(_USERSI_REFERENCE_URL, timeout=30)
        resp.raise_for_status()
        _USERSI_REFERENCE.write_bytes(resp.content)
    except Exception:
        pass


def _norm_rma(value: Any) -> str:
    import unicodedata

    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^A-Z0-9]+", " ", text.upper()).strip()


def _build_rma_name_index(by_code: dict) -> dict[str, dict]:
    """Indexe les libellés du mapping agences vers les entrées UserSI."""
    by_name: dict[str, dict] = {}
    mapping = core["MAPPING_AGENCES_DEFAULT"] or core["load_mapping_agences_from_file"]()
    for code, label in mapping.items():
        normed = _norm_rma(label)
        if normed in by_code:
            by_name[normed] = by_code[normed]
        elif normed and code in by_code:
            by_name[normed] = by_code[code]
    for code, entry in by_code.items():
        by_name.setdefault(_norm_rma(entry["agence"]), entry)
    return by_name


def _load_usersi_reference(data: bytes | None = None) -> tuple[dict, dict, int]:
    """Charge UserSI_Actifs_FINAL.xlsx → (par_code, par_nom, nb_lignes)."""
    if data is None:
        _ensure_usersi_reference()
        if not _USERSI_REFERENCE.exists():
            raise ValueError("Fichier UserSI_Actifs_FINAL.xlsx introuvable sur le serveur.")
        data = _USERSI_REFERENCE.read_bytes()
    try:
        df = pd.read_excel(io.BytesIO(data), sheet_name="Users SI actifs", engine="openpyxl")
    except ValueError:
        df = pd.read_excel(io.BytesIO(data), sheet_name=0, engine="openpyxl")
    df.columns = [str(col).strip() for col in df.columns]
    required = {"Code agence", "Nom agence", "Nom user SI"}
    if not required.issubset(set(df.columns)):
        raise ValueError("Référence UserSI : colonnes Nom agence, Code agence, Nom user SI requises.")
    by_code: dict[str, dict] = {}
    for _, row in df.iterrows():
        code = str(row.get("Code agence") or "").strip().upper()
        if not code or code == "NAN":
            continue
        entry = by_code.setdefault(
            code,
            {"code": code, "agence": str(row.get("Nom agence") or "").strip(), "users": []},
        )
        if not entry["agence"]:
            entry["agence"] = str(row.get("Nom agence") or "").strip()
        user = str(row.get("Nom user SI") or "").strip()
        if (
            user and user.upper() != "NAN"
            and not user.lower().startswith("ccl_") and "null" not in user.lower()
            and user not in entry["users"]
        ):
            entry["users"].append(user)
    by_name = _build_rma_name_index(by_code)
    return by_code, by_name, len(df)


def _resolve_intermediaire(
    value: Any,
    by_code: dict,
    by_name: dict,
) -> tuple[dict | None, str]:
    raw = str(value or "").strip()
    if not raw or raw.upper() == "NAN":
        return None, "Intermediaire vide"
    if raw.upper() in by_code:
        return by_code[raw.upper()], "code agence"
    normed = _norm_rma(raw)
    if normed in by_name:
        return by_name[normed], "nom agence (mapping)"
    digits = "".join(char for char in raw if char.isdigit())
    if digits:
        suffix = digits[-4:]
        hits = [
            entry for code, entry in by_code.items()
            if re.search(r"(\d+)$", code) and re.search(r"(\d+)$", code).group(1)[-4:] == suffix
        ]
        if len(hits) == 1:
            return hits[0], "code 4 chiffres"
    return None, "non trouvé dans UserSI_Actifs_FINAL"


@router.post("/rma/identify")
async def rma_identify(
    files: list[UploadFile] = File(...),
    reference: UploadFile | None = File(None),
) -> dict:
    """Pour chaque fichier RMA traité, déduit Agence + Utilisateur depuis Intermediaire."""
    try:
        ref_bytes = await reference.read() if reference is not None else None
        by_code, by_name, ref_rows = _load_usersi_reference(ref_bytes or None)
        out: list[dict] = []
        for upload in files:
            name = upload.filename or "fichier.xlsx"
            data = await upload.read()
            lower = name.lower()
            if lower.endswith(".csv"):
                df = pd.read_csv(io.BytesIO(data), sep=None, engine="python")
            elif lower.endswith(".xls"):
                df = pd.read_excel(io.BytesIO(data), engine="xlrd")
            else:
                df = pd.read_excel(io.BytesIO(data), engine="openpyxl")
            columns = [str(col).strip() for col in df.columns]
            df.columns = columns
            inter_col = next((col for col in columns if _norm_rma(col) == "INTERMEDIAIRE"), None)
            if not inter_col:
                out.append({"name": name, "agence": "", "codeAgence": "", "users": [],
                            "intermediaire": "", "reason": "Colonne Intermediaire absente"})
                continue
            values = [str(v).strip() for v in df[inter_col].dropna().unique() if str(v).strip()]
            resolved = None
            chosen = ""
            for value in values:
                entry, _ = _resolve_intermediaire(value, by_code, by_name)
                if entry:
                    resolved, chosen = entry, value
                    break
            out.append({
                "name": name,
                "intermediaire": chosen,
                "agence": resolved["agence"] if resolved else "",
                "codeAgence": resolved["code"] if resolved else "",
                "users": resolved["users"] if resolved else [],
                "reason": "" if resolved else "Intermediaire non résolu",
            })
        return {"ok": True, "referenceRows": ref_rows, "files": out}
    except Exception as exc:
        raise _fail(exc) from exc


# --------------------------------------------------------------------------- #
# WafaSalaf Black liste — suppression des numéros blacklistés
# --------------------------------------------------------------------------- #

_WAFASALAF_REFERENCE = STORAGE / "Blackliste au 24-12-2026.xlsx"
_WAFASALAF_REFERENCE_URL = (
    "https://raw.githubusercontent.com/Groovetreet1/newgomobilev1/main/"
    "backend/storage/Blackliste%20au%2024-12-2026.xlsx"
)
_WAFASALAF_ADDITIONS = STORAGE / "wafasalaf_blacklist_additions.json"


def _normalize_ma_phone(value: Any) -> str:
    """Normalise un numéro marocain vers 9 chiffres sans 0 ni +212 (ex. 606457895)."""
    raw = str(value or "").strip()
    if not raw or raw.lower() in ("nan", "none", "null", "na"):
        return ""
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("00212"):
        digits = digits[5:]
    elif digits.startswith("212"):
        digits = digits[3:]
    if digits.startswith("0"):
        digits = digits[1:]
    return digits if len(digits) == 9 else ""


def _ensure_wafasalaf_reference() -> None:
    if _WAFASALAF_REFERENCE.exists() and _WAFASALAF_REFERENCE.stat().st_size > 0:
        return
    try:
        import requests

        resp = requests.get(_WAFASALAF_REFERENCE_URL, timeout=30)
        resp.raise_for_status()
        _WAFASALAF_REFERENCE.write_bytes(resp.content)
    except Exception:
        pass


def _load_wafasalaf_additions() -> list[dict]:
    """Numéros ajoutés manuellement / par liste (persistés sur le disque Render)."""
    if not _WAFASALAF_ADDITIONS.exists():
        return []
    try:
        data = json.loads(_WAFASALAF_ADDITIONS.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_wafasalaf_additions(items: list[dict]) -> None:
    _WAFASALAF_ADDITIONS.write_text(
        json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _wafasalaf_additions_set() -> set[str]:
    return {
        normalized for item in _load_wafasalaf_additions()
        if (normalized := _normalize_ma_phone(item.get("phone")))
    }


def _load_wafasalaf_blacklist(data: bytes | None = None, include_additions: bool = True) -> tuple[set[str], int]:
    """Charge la blackliste WafaSalaf + ajouts → (ensemble des 9 chiffres, nb lignes)."""
    if data is None:
        _ensure_wafasalaf_reference()
        if not _WAFASALAF_REFERENCE.exists():
            raise ValueError(
                "Fichier « Blackliste au 24-12-2026.xlsx » introuvable sur le serveur."
            )
        data = _WAFASALAF_REFERENCE.read_bytes()
    df = pd.read_excel(io.BytesIO(data), engine="openpyxl")
    if df.empty:
        values: set[str] = set()
    else:
        col = next((str(c).strip() for c in df.columns if _norm_rma(c) in ("TEL", "TELEPHONE", "TEL_GSM", "PHONE")), str(df.columns[0]).strip())
        values = {
            normalized for value in df[col].tolist()
            if (normalized := _normalize_ma_phone(value))
        }
    rows = len(df)
    if include_additions:
        values |= _wafasalaf_additions_set()
    return values, rows


def _find_phone_column(df: pd.DataFrame) -> str | None:
    for col in df.columns:
        name = _norm_rma(col)
        if name in ("TEL", "TELEPHONE", "TEL_GSM", "PHONE", "GSM", "MOBILE", "NUMERO", "NUMERO DE TELEPHONE", "CONTACT"):
            return col
    for col in df.columns:
        sample = df[col].dropna().astype(str).head(20).tolist()
        if sample and sum(bool(_normalize_ma_phone(v)) for v in sample) >= max(1, len(sample) // 2):
            return col
    return None


class WafaSalafAddBody(BaseModel):
    phones: list[str] = []


def _parse_phone_input(raw: Any) -> list[str]:
    """Accepte un numéro unique, une liste séparée par virgules/points-virgules/sauts de ligne, ou un texte libre."""
    text = str(raw or "")
    parts = re.split(r"[\r\n,;|]+", text)
    return [p.strip() for p in parts if p.strip()]


@router.get("/wafasalaf/additions")
def wafasalaf_get_additions() -> dict:
    items = _load_wafasalaf_additions()
    return {
        "ok": True,
        "additions": items,
        "count": len(items),
        "baseRows": _load_wafasalaf_blacklist(include_additions=False)[1],
        "baseCount": len(_load_wafasalaf_blacklist(include_additions=False)[0]),
    }


@router.post("/wafasalaf/additions")
async def wafasalaf_add_additions(payload: WafaSalafAddBody) -> dict:
    """Ajoute un ou plusieurs numéros (ou une liste téléversée) à la blackliste."""
    try:
        items = _load_wafasalaf_additions()
        seen = {_normalize_ma_phone(i.get("phone")) for i in items}
        added: list[str] = []
        invalid: list[str] = []
        for raw in payload.phones or []:
            for part in _parse_phone_input(raw):
                normalized = _normalize_ma_phone(part)
                if not normalized:
                    invalid.append(part)
                    continue
                if normalized in seen:
                    continue
                seen.add(normalized)
                items.append({"phone": f"+212{normalized}", "addedAt": datetime.now().isoformat(timespec="seconds")})
                added.append(normalized)
        _save_wafasalaf_additions(items)
        return {
            "ok": True,
            "added": len(added),
            "addedNumbers": added,
            "invalid": invalid,
            "count": len(items),
            "totalBlacklist": len(_load_wafasalaf_blacklist()[0]),
        }
    except Exception as exc:
        raise _fail(exc) from exc


@router.delete("/wafasalaf/additions/{phone:path}")
def wafasalaf_delete_addition(phone: str) -> dict:
    norm = _normalize_ma_phone(phone)
    items = [i for i in _load_wafasalaf_additions() if _normalize_ma_phone(i.get("phone")) != norm]
    _save_wafasalaf_additions(items)
    return {"ok": True, "count": len(items)}


@router.post("/wafasalaf/additions/upload")
async def wafasalaf_upload_additions(files: list[UploadFile] = File(...)) -> dict:
    """Ajoute tous les numéros d'un ou plusieurs fichiers à la blackliste."""
    try:
        raw_values: list[str] = []
        for upload in files:
            data = await upload.read()
            name = (upload.filename or "").lower()
            if name.endswith(".csv"):
                df = pd.read_csv(io.BytesIO(data), sep=None, engine="python", dtype=str)
            elif name.endswith(".xls"):
                df = pd.read_excel(io.BytesIO(data), engine="xlrd", dtype=str)
            else:
                df = pd.read_excel(io.BytesIO(data), engine="openpyxl", dtype=str)
            if df.empty:
                continue
            col = _find_phone_column(df) or str(df.columns[0]).strip()
            raw_values.extend(str(v) for v in df[col].dropna().tolist())
        return await wafasalaf_add_additions(WafaSalafAddBody(phones=raw_values))
    except Exception as exc:
        raise _fail(exc) from exc


@router.post("/wafasalaf/clean")
async def wafasalaf_clean(
    files: list[UploadFile] = File(...),
    reference: UploadFile | None = File(None),
) -> dict:
    """Supprime de chaque fichier les lignes dont le numéro est dans la blackliste."""
    try:
        ref_bytes = await reference.read() if reference is not None else None
        blacklist, ref_rows = _load_wafasalaf_blacklist(ref_bytes or None)
        out: list[dict] = []
        for upload in files:
            name = upload.filename or "liste.xlsx"
            data = await upload.read()
            lower = name.lower()
            if lower.endswith(".csv"):
                df = pd.read_csv(io.BytesIO(data), sep=None, engine="python", dtype=str)
            elif lower.endswith(".xls"):
                df = pd.read_excel(io.BytesIO(data), engine="xlrd", dtype=str)
            else:
                df = pd.read_excel(io.BytesIO(data), engine="openpyxl", dtype=str)
            columns = [str(col).strip() for col in df.columns]
            df.columns = columns
            phone_col = _find_phone_column(df)
            if phone_col is None:
                raise ValueError(f"Colonne téléphone introuvable dans « {name} ».")
            normalized = df[phone_col].apply(_normalize_ma_phone)
            mask = normalized.isin(blacklist)
            removed_rows = df[mask].copy()
            kept = df[~mask].copy()
            out_name = f"WAFASALAF_CLEAN_{Path(name).stem}.xlsx"
            buffer = io.BytesIO()
            with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
                kept.to_excel(writer, index=False)
            kept_bytes = buffer.getvalue()
            saved = _save(out_name, kept_bytes, "xlsx")
            removed_file = None
            if not removed_rows.empty:
                buffer = io.BytesIO()
                with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
                    removed_rows.to_excel(writer, index=False)
                removed_file = _save(f"WAFASALAF_REMOVED_{Path(name).stem}.xlsx", buffer.getvalue(), "xlsx")
            out.append({
                "name": name,
                "phoneColumn": phone_col,
                "rowsIn": len(df),
                "rowsRemoved": int(mask.sum()),
                "rowsOut": len(kept),
                "cleanFile": saved,
                "removedFile": removed_file,
                "removedNumbers": removed_rows[phone_col].astype(str).head(20).tolist(),
            })
        return {
            "ok": True,
            "blacklistRows": ref_rows,
            "blacklistCount": len(blacklist),
            "addedCount": len(_load_wafasalaf_additions()),
            "files": out,
        }
    except Exception as exc:
        raise _fail(exc) from exc


# --------------------------------------------------------------------------- #
# RMA — matching Intermediaire → Agence / Utilisateur via UserSI_Actifs_FINAL
# --------------------------------------------------------------------------- #

_USERSI_REFERENCE = STORAGE / "UserSI_Actifs_FINAL.xlsx"
_USERSI_REFERENCE_URL = (
    "https://raw.githubusercontent.com/Groovetreet1/newgomobilev1/main/"
    "backend/storage/UserSI_Actifs_FINAL.xlsx"
)


def _ensure_usersi_reference() -> None:
    """Télécharge la référence UserSI dans le disque persistant si absente."""
    if _USERSI_REFERENCE.exists() and _USERSI_REFERENCE.stat().st_size > 0:
        return
    try:
        import requests

        resp = requests.get(_USERSI_REFERENCE_URL, timeout=30)
        resp.raise_for_status()
        _USERSI_REFERENCE.write_bytes(resp.content)
    except Exception:
        # L'utilisateur peut aussi téléverser le fichier depuis l'interface.
        pass


def _norm_rma(value: Any) -> str:
    """Normalise un libellé pour le matching (accents, casse, ponctuation)."""
    import unicodedata

    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^A-Z0-9]+", " ", text.upper()).strip()


def _load_usersi_reference(data: bytes | None = None) -> tuple[dict, dict, int]:
    """Charge la référence UserSI_Actifs_FINAL.xlsx (ou un fichier téléversé).

    Renvoie (par_code, par_nom, total_lignes) où par_code[CODE AGENCE] contient
    le nom d'agence et la liste des Nom user SI actifs.
    """
    if data is None:
        _ensure_usersi_reference()
        if not _USERSI_REFERENCE.exists():
            raise ValueError(
                "Fichier de référence UserSI_Actifs_FINAL.xlsx introuvable sur le serveur."
            )
        data = _USERSI_REFERENCE.read_bytes()
    sheet = "Users SI actifs"
    try:
        df = pd.read_excel(io.BytesIO(data), sheet_name=sheet, engine="openpyxl")
    except ValueError:
        df = pd.read_excel(io.BytesIO(data), sheet_name=0, engine="openpyxl")
    required = {"Code agence", "Nom agence", "Nom user SI"}
    if not required.issubset({str(col).strip() for col in df.columns}):
        df.columns = [str(col).strip() for col in df.columns]
    if not required.issubset({str(col).strip() for col in df.columns}):
        raise ValueError(
            "Le fichier de référence doit contenir : Nom agence, Code agence, Nom user SI."
        )
    df.columns = [str(col).strip() for col in df.columns]
    by_code: dict[str, dict] = {}
    for _, row in df.iterrows():
        code = str(row.get("Code agence") or "").strip().upper()
        if not code or code == "NAN":
            continue
        entry = by_code.setdefault(
            code,
            {"code": code, "agence": str(row.get("Nom agence") or "").strip(), "users": []},
        )
        if not entry["agence"]:
            entry["agence"] = str(row.get("Nom agence") or "").strip()
        user = str(row.get("Nom user SI") or "").strip()
        if user and user.upper() != "NAN" and not user.lower().startswith("ccl_") and "null" not in user.lower():
            if user not in entry["users"]:
                entry["users"].append(user)
    return by_code, _build_rma_name_index(by_code), len(df)


def _resolve_intermediaire(
    intermediaire: Any,
    by_code: dict,
    by_name: dict,
) -> tuple[dict | None, str]:
    """Résout un Intermediaire (code AGENT_Axxxx, BGD_Bxxxx ou nom) vers la référence."""
    raw = str(intermediaire or "").strip()
    if not raw or raw.upper() == "NAN":
        return None, "Intermediaire vide"
    upper = raw.upper()
    if upper in by_code:
        return by_code[upper], "code agence"
    normed = _norm_rma(raw)
    if normed in by_name:
        return by_name[normed], "nom agence (mapping)"
    digits = "".join(char for char in raw if char.isdigit())
    if digits:
        suffix = digits[-4:]
        hits = [entry for code, entry in by_code.items() if re.search(r"(\d+)$", code) and re.search(r"(\d+)$", code).group(1)[-4:] == suffix]
        if len(hits) == 1:
            return hits[0], "code 4 chiffres"
    return None, "non trouvé dans UserSI_Actifs_FINAL"



