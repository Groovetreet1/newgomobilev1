"""GoMobile Studio Ã¢â‚¬â€ FastAPI bridge around the untouched gomobile.py logic."""

from __future__ import annotations

import io
import json
import math
import os
import re
import uuid
import zipfile
from datetime import date, datetime, time as dt_time
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import quote, unquote

import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from app.advanced import router as advanced_router
from app.auth import record_activity, router as auth_router, user_from_request
from app.gomobile_config_api import router as gomobile_config_router
from app.gomobile_settings import effective_base, effective_key
from app.loader import BACKEND_DIR, core
from gomobile_api import (
    GomobileAPI,
    GomobileAPIError,
    GOMOBILE_TIMEZONE,
    build_campaign_payload,
    build_schedule,
    did_id,
    flow_label,
    parse_headers_from_bytes,
)

STORAGE_DIR = BACKEND_DIR / "storage"
STORAGE_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="GoMobile Studio API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth_router)
app.include_router(gomobile_config_router)
app.include_router(advanced_router)


DOWNLOAD_SUFFIXES = {".zip", ".xlsx", ".xls", ".csv", ".txt", ".json"}


@app.get("/files/{rel_path:path}", include_in_schema=False)
def download_file(rel_path: str):
    """Serve generated artifacts only Ã¢â‚¬â€ never the auth storage files.

    Every generated file lives under /files/<job>/<name>. Auth state
    (users.json, auth_secret.key, invites.json) sits at the root of the
    storage directory and must stay unreachable from this public route.
    """
    parts = PurePosixPath(unquote(rel_path)).parts
    if len(parts) < 2 or any(part in ("", ".", "..") for part in parts):
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    if "\\" in parts[0] or Path(parts[0]).name != parts[0]:
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    root = STORAGE_DIR.resolve()
    target = root.joinpath(*parts).resolve()
    if (
        not str(target).startswith(str(root) + os.sep)
        or target.suffix.lower() not in DOWNLOAD_SUFFIXES
        or not target.is_file()
    ):
        raise HTTPException(status_code=404, detail="Fichier introuvable.")
    return FileResponse(target, filename=target.name)


@app.middleware("http")
async def auth_guard(request, call_next):
    """Every business API call requires a valid session token."""
    path = request.url.path
    public = (
        path.startswith("/api/auth/")
        or path.startswith("/files/")
        or path in ("/api/health", "/health", "/api/tools", "/", "/docs", "/redoc", "/openapi.json")
        or path.startswith("/docs")
    )
    if path.startswith("/api/") and not public:
        user = user_from_request(request)
        if not user:
            return JSONResponse(status_code=401, content={"detail": "Authentification requise."})
        record_activity(
            request, user.get("email", ""), "activitÃƒÂ© API", throttle_seconds=300
        )
    return await call_next(request)


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

def as_bytes(value: Any) -> bytes:
    if value is None:
        return b""
    if isinstance(value, bytes):
        return value
    if hasattr(value, "getvalue"):
        return value.getvalue()
    if hasattr(value, "read"):
        return value.read()
    return bytes(value)


def as_file(upload: UploadFile) -> io.BytesIO:
    """Wrap an UploadFile into a seekable BytesIO carrying a `.name`."""
    buffer = io.BytesIO(upload.file.read())
    buffer.name = upload.filename or "fichier"
    return buffer


def jsonable(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, str)):
        return value
    if isinstance(value, float):
        return None if math.isnan(value) or math.isinf(value) else value
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()}
    try:
        if bool(pd.isna(value)):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        try:
            return jsonable(value.item())
        except (ValueError, TypeError):
            pass
    return str(value)


def df_preview(df: pd.DataFrame, limit: int = 8) -> dict:
    if df is None:
        return {"columns": [], "rows": []}
    return {
        "columns": [str(c) for c in df.columns],
        "rows": [
            [jsonable(v) for v in row]
            for row in df.head(limit).itertuples(index=False, name=None)
        ],
    }


def stats_rows(df: pd.DataFrame | None) -> list[dict]:
    if df is None or df.empty:
        return []
    out = []
    for record in df.to_dict("records"):
        row = {str(k): jsonable(v) for k, v in record.items()}
        # Normalized aliases (the original French keys are kept too).
        alias: dict[str, Any] = {}
        for key, value in row.items():
            k = key.casefold()
            if "feuille" in k:
                alias["feuille"] = value
            elif "non valides" in k or "invalides" in k:
                alias["lignesInvalides"] = value
            elif "originales" in k:
                alias["lignesOriginales"] = value
            elif "valides" in k:
                alias["lignesValides"] = value
            elif "sans" in k and "t" in k:
                alias["sansTelephone"] = value
            elif "prefixe" in k or "prÃƒÂ©fixe" in k:
                alias["mauvaisPrefixe"] = value
            elif "doublon" in k:
                alias["doublons"] = value
            elif "remarque" in k:
                alias["remarque"] = value
        row.update(alias)
        out.append(row)
    return out


def save_file(name: str, data: bytes, kind: str = "") -> dict:
    job = uuid.uuid4().hex[:10]
    folder = STORAGE_DIR / job
    folder.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r'[\\/:*?"<>|]+', "_", str(name))[:160] or "fichier"
    path = folder / safe
    path.write_bytes(data)
    return {
        "name": safe,
        "url": f"/files/{job}/{quote(safe)}",
        "size": len(data),
        "kind": kind or Path(safe).suffix.lstrip(".").lower(),
    }


def next_month_compact() -> str:
    now = datetime.now()
    month, year = now.month + 1, now.year
    if month > 12:
        month, year = 1, year + 1
    return f"{month:02d}{year}"


def fail(exc: Exception) -> HTTPException:
    return HTTPException(status_code=500, detail=str(exc) or exc.__class__.__name__)


def api_error(exc: GomobileAPIError, status: int = 401) -> HTTPException:
    """Return a readable error for network/DNS failures instead of a raw traceback."""
    text = str(exc)
    if "Erreur rÃƒÂ©seau" in text or "DÃƒÂ©lai dÃƒÂ©passÃƒÂ©" in text:
        return HTTPException(
            status_code=502,
            detail=(
                "Impossible de joindre l'API GoMobile (problÃƒÂ¨me rÃƒÂ©seau ou DNS) : "
                "vÃƒÂ©rifiez la connexion du serveur et l'URL de base, puis rÃƒÂ©essayez."
            ),
        )
    return HTTPException(status_code=status, detail=text)


# --------------------------------------------------------------------------- #
# Health
# --------------------------------------------------------------------------- #

@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "service": "gomo-studio", "version": "1.0.0"}


@app.get("/health")
def health_alias() -> dict:
    return health()


@app.get("/api/tools")
def tools() -> dict:
    return {
        "ok": True,
        "tools": [
            {"id": "eqdom", "name": "EQDOM Ã‚Â· Marketing"},
            {"id": "avt", "name": "AVT Ã¢â€ â€™ APT"},
            {"id": "agency", "name": "Traitement Agence"},
            {"id": "campaigns", "name": "Campagnes GoMobile"},
            {"id": "report", "name": "IN_REPORT / IN_SVI"},
        ],
    }


# --------------------------------------------------------------------------- #
# 1. EQDOM Marketing
# --------------------------------------------------------------------------- #

@app.post("/api/agency/rma-check")
async def agency_rma_check(files: list[UploadFile] = File(...)) -> dict:
    """Pré-contrôle des fichiers RMA avant le lancement du traitement.

    Vérifie les colonnes du template, la détection d'agence et la complétude
    des N° Police (15 chiffres) afin de permettre une correction avant lancement.
    """
    try:
        checks = []
        for upload in files:
            raw_bytes = await upload.read()
            class _CheckBytes(io.BytesIO):
                def __init__(self, data: bytes, name: str) -> None:
                    super().__init__(data)
                    self.name = name
            raw = core["lire_fichier_agence"](_CheckBytes(raw_bytes, upload.filename or "fichier.xlsx"))
            manquantes = core["detecter_colonnes_manquantes_template_rma"](raw)
            code, nom, _numero, raison = core["detecter_agence_depuis_police_agence"](raw)
            qualite = core["analyser_qualite_valeurs_rma"](raw, "FR")
            col_pol = core["trouver_colonne_police_agence"](raw)
            police_invalides = int(qualite.get("police_invalides", 0) or 0)
            police_total = int(qualite.get("police_total", 0) or 0)
            # Détection d'un code ancien / double code : les N° Police présents
            # ne correspondent plus au mapping courant et seraient régénérés.
            old_code = None
            new_code = None
            try:
                double, nouveau, details = core["analyser_double_code_agence"](raw)
                if double and nouveau:
                    old_code = str((details or {}).get("code_intermediaire") or _numero or "")
                    new_code = str(nouveau)
            except Exception:
                pass
            regen_requise = bool(old_code and new_code and old_code != new_code)
            # Détecte les N° Police stockés comme nombres / format scientifique
            # dans Excel (XL_CELL_NUMBER ou cell.data_type == 'n') : le format
            # flottant écrase les derniers chiffres et affiche 5,86E+14.
            numeric_police = 0
            try:
                lower = (upload.filename or "").lower()
                if lower.endswith(".xls") or raw_bytes.startswith(b"\xd0\xcf\x11\xe0"):
                    import xlrd
                    book = xlrd.open_workbook(file_contents=raw_bytes)
                    sheet = book.sheet_by_index(0)
                    headers = [str(sheet.cell_value(0, c)).strip() for c in range(sheet.ncols)]
                    pol_idx = next(
                        (i for i, h in enumerate(headers) if "police" in core["nettoyer_colonne_agence"](h)),
                        None,
                    )
                    if pol_idx is not None:
                        numeric_police = sum(
                            1 for r in range(1, sheet.nrows)
                            if sheet.cell(r, pol_idx).ctype == xlrd.XL_CELL_NUMBER
                        )
                elif raw_bytes.startswith(b"PK"):
                    from openpyxl import load_workbook
                    wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=False)
                    ws = wb.active
                    rows_iter = ws.iter_rows()
                    headers = [str(c.value or "").strip() for c in next(rows_iter, [])]
                    pol_idx = next(
                        (i for i, h in enumerate(headers) if "police" in core["nettoyer_colonne_agence"](h)),
                        None,
                    )
                    if pol_idx is not None:
                        for row in rows_iter:
                            if pol_idx < len(row):
                                cell = row[pol_idx]
                                if cell.data_type == "n" or (
                                    isinstance(cell.value, str) and "E" in cell.value.upper()
                                ):
                                    numeric_police += 1
                    wb.close()
            except Exception:
                pass
            police_anomalie = bool(police_invalides or regen_requise or numeric_police or not nom or manquantes)
            contact = None
            if police_anomalie:
                try:
                    from app.advanced import _load_usersi_reference
                    by_code, by_name, _ = _load_usersi_reference()
                    entry = by_code.get(str(code or "").upper())
                    if entry is None:
                        entry = by_name.get(core["_norm_agence_key"](nom or ""))
                    if entry:
                        contact = {
                            "agence": entry["agence"],
                            "codeAgence": entry["code"],
                            "users": entry["users"],
                        }
                except Exception:
                    pass
            issues = []
            if manquantes:
                issues.append(f"Colonnes manquantes : {', '.join(manquantes)}")
            if not nom:
                issues.append(raison or "Agence non détectée")
            if police_invalides:
                issues.append(f"N° police non complet : {police_invalides}/{police_total} ligne(s) (15 chiffres requis)")
            if numeric_police:
                issues.append(
                    f"N° police enregistré comme nombre / format scientifique dans Excel "
                    f"({numeric_police}/{police_total} ligne(s)) : chiffres perdus (ex. 5,86E+14). "
                    "Traitement bloqué — demandez à l’agence de corriger les N° Police en texte."
                )
            if regen_requise:
                issues.append(
                    f"N° police non conforme au mapping (code {old_code} → {new_code}) : "
                    "traitement bloqué pour éviter une régénération automatique. "
                    "Contactez l’agence et l’utilisateur SI ci-dessous pour corriger les N° Police."
                )
            checks.append({
                "name": upload.filename or "fichier.xlsx",
                "columns": [str(c) for c in raw.columns],
                "rows": len(raw),
                "agence": nom or "",
                "codeAgence": code or "",
                "policeColumn": col_pol or "",
                "policeTotal": police_total,
                "policeInvalid": police_invalides,
                "numericPolice": numeric_police,
                "missingColumns": manquantes,
                "regenRequise": regen_requise,
                "policeAnomalie": police_anomalie,
                "oldCode": old_code,
                "newCode": new_code,
                "contact": contact,
                "ok": not issues,
                "issues": issues,
            })
        return {"ok": True, "checks": checks}
    except Exception as exc:
        raise fail(exc)


@app.post("/api/agency/mamda-prepare")
async def agency_mamda_prepare(
    file: UploadFile = File(...),
    reference: UploadFile | None = File(None),
    chunkSize: int = Form(4000),
) -> dict:
    """PrÃƒÂ©pare un traitement MAMDA API par lots sur Render Starter.

    Le fichier source et le mapping sont mis en cache sur le disque persistant
    (jamais en RAM entre deux requÃƒÂªtes) ; le client appelle ensuite
    /api/agency/mamda-chunk pour chaque lot, puis /api/agency/mamda-merge.
    """
    try:
        job = uuid.uuid4().hex[:10]
        folder = STORAGE_DIR / f"mamda_{job}"
        folder.mkdir(parents=True, exist_ok=True)
        src_bytes = await file.read()
        src_path = folder / (file.filename or "source.xlsx")
        src_path.write_bytes(src_bytes)
        ref_df = None
        if reference is not None:
            ref_bytes = await reference.read()
            ref_path = folder / "reference.xlsx"
            ref_path.write_bytes(ref_bytes)
            class _RefNamed(io.BytesIO):
                def __init__(self, data: bytes, name: str) -> None:
                    super().__init__(data)
                    self.name = name
            ref_df = core["lire_fichier_agence"](_RefNamed(ref_bytes, reference.filename or "reference.xlsx"))
            ref_df.to_pickle(folder / "reference.pkl")
        class _NamedBytes(io.BytesIO):
            def __init__(self, data: bytes, name: str) -> None:
                super().__init__(data)
                self.name = name

        raw, sheets = core["lire_fichier_agence_multifeuilles"](_NamedBytes(src_bytes, src_path.name))
        # Cache le dataframe fusionné pour éviter de relire le XLSX à chaque lot.
        raw.to_pickle(folder / "source.pkl")
        size = max(500, min(int(chunkSize), 10000))
        return {
            "ok": True,
            "job": job,
            "name": file.filename or "source.xlsx",
            "sheets": sheets,
            "rows": len(raw),
            "chunkSize": size,
            "chunks": math.ceil(len(raw) / size),
        }
    except Exception as exc:
        raise fail(exc)


@app.post("/api/agency/mamda-chunk")
async def agency_mamda_chunk(
    job: str = Form(...),
    chunkIndex: int = Form(0),
) -> dict:
    """Traite un lot d'un job prÃƒÂ©parÃƒÂ© par /api/agency/mamda-prepare."""
    try:
        folder = STORAGE_DIR / f"mamda_{re.sub(r'[^a-zA-Z0-9_]', '', job)}"
        cache = folder / "source.pkl"
        if not cache.exists():
            raise ValueError("Job MAMDA introuvable ou expiré.")
        raw = pd.read_pickle(cache)
        ref_cache = folder / "reference.pkl"
        if ref_cache.exists():
            ref_df = pd.read_pickle(ref_cache)
        else:
            agencies = core["load_mapping_agences_from_file"]()
            core["_sync_mapping_globals"](agencies)
            ref_df = pd.DataFrame([
                {"agence": name, "code_agence": code}
                for code, name in agencies.items()
            ])
        mapping = _enhance_mamda_mapping(core["construire_mapping_mamda"](ref_df))
        chunk_size = 4000
        start = max(0, int(chunkIndex)) * chunk_size
        end = start + chunk_size
        chunk = raw.iloc[start:end].copy()
        col = core["trouver_colonne_mamda_api"](chunk, "date")
        detected = core["detecter_format_date_agence"](chunk, col) if col is not None else "FR"
        df, info = core["traiter_fichier_mamda_api"](chunk, mapping, detected)
        out_bytes = as_bytes(core["to_excel_bytes_mamda_api"](df))
        return {
            "ok": True,
            "job": job,
            "chunkIndex": int(chunkIndex),
            "rowsIn": len(raw),
            "start": start,
            "end": min(end, len(raw)),
            "rowsOut": len(df),
            "info": jsonable(info) if isinstance(info, dict) else {},
            "file": save_file(f"MAMDA_API_PART_{int(chunkIndex)+1}.xlsx", out_bytes, "xlsx"),
        }
    except Exception as exc:
        raise fail(exc)


@app.post("/api/agency/mamda-merge")
async def agency_mamda_merge(
    chunks: list[UploadFile] = File(...),
    supprNA: str = Form("false"),
) -> dict:
    """Assemble les lots MAMDA API (write_only) et gere les code_agence = NA."""
    try:
        if not chunks:
            raise ValueError("Aucun lot a assembler.")
        drop_na = str(supprNA).lower() in ("true", "1", "yes", "on")
        frames = []
        total_na = 0
        agences_manquantes: dict = {}
        for chunk in chunks:
            chunk_bytes = await chunk.read()
            chunk_df = pd.read_excel(io.BytesIO(chunk_bytes), dtype=str,
                                     engine="calamine", keep_default_na=False)
            frames.append(chunk_df)
            if "code_agence" in chunk_df.columns:
                na_mask = chunk_df["code_agence"].astype(str).str.upper() == "NA"
                total_na += int(na_mask.sum())
                if "agence" in chunk_df.columns:
                    counts = chunk_df.loc[na_mask, "agence"].value_counts().to_dict()
                    for key, value in counts.items():
                        agences_manquantes[str(key)] = agences_manquantes.get(str(key), 0) + int(value)
        df = pd.concat(frames, ignore_index=True) if len(frames) > 1 else frames[0]
        base = Path(chunks[0].filename or "MAMDA_API").stem
        clean_base = re.sub(r"_PART_\d+$", "", base)
        na_mask = df["code_agence"].astype(str).str.upper() == "NA" if "code_agence" in df.columns else pd.Series(False, index=df.index)

        out_files: list[dict] = []
        clean = df[~na_mask].reset_index(drop=True) if drop_na else df
        clean_name = f"{clean_base}_SANS_NA.xlsx" if drop_na else f"{clean_base}_TRAITE.xlsx"
        out_files.append({
            "name": clean_name,
            "columns": [str(c) for c in clean.columns],
            "rows": clean.head(10).values.tolist(),
            "info": {
                "rowsIn": len(df),
                "rowsOut": len(clean),
                "nb_na": total_na,
                "chunks": len(chunks),
                "agences_manquantes": agences_manquantes,
            },
            "file": save_file(clean_name, as_bytes(core["to_excel_bytes_mamda_api"](clean)), "xlsx"),
        })
        if drop_na and total_na > 0:
            na_df = df[na_mask].reset_index(drop=True)
            na_name = f"{clean_base}_NA.xlsx"
            out_files.append({
                "name": na_name,
                "columns": [str(c) for c in na_df.columns],
                "rows": na_df.head(10).values.tolist(),
                "info": {"rowsOut": len(na_df), "nb_na": len(na_df)},
                "file": save_file(na_name, as_bytes(core["to_excel_bytes_mamda_api"](na_df)), "xlsx"),
            })
        return {
            "ok": True,
            "results": out_files,
            "archives": [],
            "nb_na": total_na,
            "agences_manquantes": agences_manquantes,
        }
    except Exception as exc:
        raise fail(exc)
        raise fail(exc)


def _enhance_mamda_mapping(mapping: dict) -> dict:
    """Add product-aware keys (MAMDA/MCMA) and suffix/prefix variants.

    The reference list often writes ``Agadir  MAMDA`` while the treatment file
    writes ``MAMDA AGADIR``. The original key generator only strips a leading
    MAMDA, so both spellings never meet. We keep every explicit key and add
    variants without overwriting an existing one.
    """
    enhanced = dict(mapping)
    for key, value in list(mapping.items()):
        normalized = core["_norm_agence_key"](key)
        if not normalized:
            continue
        base = re.sub(r"\b(MAMDA|MCMA)\b", "", normalized).strip()
        base = re.sub(r"\s+", " ", base)
        if not base:
            continue
        tokens = set()
        for source in (str(key), str(value)):
            upper = source.upper()
            if "MAMDA" in upper:
                tokens.add("MAMDA")
            if "MCMA" in upper:
                tokens.add("MCMA")
        for token in tokens:
            for candidate in (f"{token} {base}", f"{token}_{base}"):
                if candidate not in enhanced:
                    enhanced[candidate] = value
        for candidate in (base, base.replace(" ", "_")):
            if candidate not in enhanced:
                enhanced[candidate] = value
    return enhanced


def _eqdom_sms_filter(processed: dict[str, Any]) -> tuple[dict, dict]:
    """SMS: drop numbers starting with 05 (keep mobile 06/07 only)."""
    result: dict[str, Any] = {}
    removed: dict[str, int] = {}
    for name, frame in processed.items():
        if "telephone" not in frame.columns:
            result[name] = frame
            removed[str(name)] = 0
            continue
        def _digits(value: Any) -> str:
            digits = re.sub(r"\D", "", str(value or ""))
            if digits.startswith("212") and len(digits) >= 11:
                digits = "0" + digits[3:]
            return digits
        mask = frame["telephone"].astype(str).map(_digits).str.startswith("05")
        removed[str(name)] = int(mask.sum())
        result[name] = frame[~mask].copy()
    return result, removed


def _eqdom_zip(processed: dict, name_template: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for index, (sheet_name, frame) in enumerate(processed.items(), start=1):
            excel = io.BytesIO()
            with pd.ExcelWriter(excel, engine="xlsxwriter") as writer:
                frame.to_excel(writer, index=False, sheet_name=str(sheet_name)[:31])
            archive.writestr(name_template.format(n=index), excel.getvalue())
    buffer.seek(0)
    return buffer.getvalue()


@app.post("/api/eqdom/process")
async def eqdom_process(file: UploadFile = File(...), mode: str = Form("appel")) -> dict:
    try:
        mode_clean = (mode or "appel").strip().lower()
        content = await file.read()
        processed, stats_df = core["traiter_classeur"](io.BytesIO(content))

        sms_removed: dict[str, int] = {}
        if mode_clean == "sms":
            processed, sms_removed = _eqdom_sms_filter(processed)
            column = "SMS 05 supprimÃƒÂ©s"
            stats_df[column] = stats_df["Feuille"].astype(str).map(sms_removed).fillna(0).astype(int)
            for name, frame in processed.items():
                mask = stats_df["Feuille"].astype(str) == str(name)
                stats_df.loc[mask, "Lignes valides"] = len(frame)
                stats_df.loc[mask, "Lignes non valides"] = (
                    stats_df.loc[mask, "Lignes originales"] - len(frame)
                )
            total_mask = stats_df["Feuille"].astype(str).str.upper() == "TOTAL"
            stats_df.loc[total_mask, column] = int(sum(sms_removed.values()))
            stats_df.loc[total_mask, "Lignes valides"] = sum(len(f) for f in processed.values())
            stats_df.loc[total_mask, "Lignes non valides"] = (
                stats_df.loc[total_mask, "Lignes originales"]
                - stats_df.loc[total_mask, "Lignes valides"]
            )

        combined = core["build_combined_excel"](processed)
        date_compact = datetime.now().strftime("%d%m%Y")
        if mode_clean == "sms":
            zipped = _eqdom_zip(
                processed,
                f"EQDOM_MRKG_FIC_SMS_SEGEMENT{{n}}_{date_compact}.xlsx",
            )
            excel_name = "EQDOM_MRKG_FIC_SMS_SEGEMENT.xlsx"
            zip_name = f"EQDOM_MRKG_FIC_SMS_SEGMENTS_{date_compact}.zip"
        else:
            zipped = core["build_zip"](processed)
            excel_name = "EQDOM_RECOUV_FIC_SEGEMENT.xlsx"
            zip_name = "EQDOM_RECOUV_FIC_SEGMENTS.zip"

        return {
            "ok": True,
            "mode": mode_clean,
            "smsRemoved": sms_removed,
            "sheets": [
                {"name": str(name), **df_preview(df, 10)}
                for name, df in processed.items()
            ],
            "stats": stats_rows(stats_df),
            "files": [
                save_file(excel_name, combined, "xlsx"),
                save_file(zip_name, zipped, "zip"),
            ],
        }
    except Exception as exc:
        raise fail(exc) from exc


# --------------------------------------------------------------------------- #
# 2. AVT Ã¢â€ â€™ APT cleaning
# --------------------------------------------------------------------------- #

@app.post("/api/boa/clean")
async def boa_clean(files: list[UploadFile] = File(...)) -> dict:
    try:
        results: list[dict] = []
        zip_ok = io.BytesIO()
        zip_bad = io.BytesIO()
        bad_count = 0

        with zipfile.ZipFile(zip_ok, "w", zipfile.ZIP_DEFLATED) as z_ok, \
             zipfile.ZipFile(zip_bad, "w", zipfile.ZIP_DEFLATED) as z_bad:
            for upload in files:
                name = upload.filename or "fichier.txt"
                if "OUT_REPORT" in name.upper() or "_REPORT_" in name.upper():
                    continue
                content = await upload.read()
                buffer = io.BytesIO(content)
                buffer.name = name

                df_in = core["read_avt"](buffer)
                rows_in = len(df_in)
                gsm_empty = int(
                    (df_in["TEL_GSM"].astype(str).str.strip() == "").sum()
                ) if "TEL_GSM" in df_in.columns else 0

                df_filled, valid_mask = core["apply_business_rules"](df_in)
                # Original logic: count before/after dedup on the valid subset.
                valid_rows = df_filled[valid_mask]
                df_valid = valid_rows.drop_duplicates(
                    subset=["TEL_GSM"], keep="first"
                ).copy()
                df_invalid = df_filled[~valid_mask].copy()
                duplicates = len(valid_rows) - len(df_valid)

                base = name.replace("( AVT )", "").replace(".txt", "").strip()
                out_ok = f"BOA_FIC_{base}.xlsx"
                out_bad = f"BOA_FIC_{base}_supprimes.xlsx"
                ok_bytes = as_bytes(core["df_to_styled_excel_bytes"](df_valid))
                z_ok.writestr(out_ok, ok_bytes)

                invalid_file = None
                if not df_invalid.empty:
                    bad_bytes = as_bytes(core["df_to_styled_excel_bytes"](df_invalid))
                    z_bad.writestr(out_bad, bad_bytes)
                    bad_count += 1
                    invalid_file = save_file(out_bad, bad_bytes, "xlsx")

                results.append({
                    "name": name,
                    "stats": {
                        "input": rows_in,
                        "gsmEmpty": gsm_empty,
                        "duplicates": duplicates,
                        "valid": len(df_valid),
                        "invalid": len(df_invalid),
                    },
                    **df_preview(df_valid, 10),
                    "validFile": save_file(out_ok, ok_bytes, "xlsx"),
                    "invalidFile": invalid_file,
                })

        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        archives = [save_file(f"APT_OK_{ts}.zip", zip_ok.getvalue(), "zip")]
        if bad_count:
            archives.append(save_file(f"APT_SUPPRIMES_{ts}.zip", zip_bad.getvalue(), "zip"))
        return {"ok": True, "results": results, "archives": archives}
    except Exception as exc:
        raise fail(exc) from exc


# --------------------------------------------------------------------------- #
# 3. Traitement Agence (CAT / SAHAM / MAMDA / MAMDA API)
# --------------------------------------------------------------------------- #

@app.post("/api/agency/process")
async def agency_process(
    files: list[UploadFile] = File(...),
    kind: str = Form("cat"),
    dateFormat: str = Form("FR"),
    agencyCode: str = Form(""),
    reference: UploadFile | None = File(None),
    customName: str = Form(""),
    supprNA: str = Form("false"),
    codeBaseManuel: str = Form(""),
    mois: str = Form(""),
    annee: str = Form(""),
    forceRegenererTous: str = Form("false"),
    ancienPrefixe: str = Form(""),
    nouveauPrefixe: str = Form(""),
) -> dict:
    try:
        fmt = "US" if str(dateFormat).upper().startswith("US") else "FR"
        truthy = ("true", "1", "yes", "on")
        drop_na = str(supprNA).lower() in truthy
        force = str(forceRegenererTous).lower() in truthy
        old_prefix, new_prefix = ancienPrefixe.strip(), nouveauPrefixe.strip()
        replace_prefix = (old_prefix, new_prefix) if old_prefix and new_prefix else None

        mapping = None
        if kind in ("mamda", "mamdaApi"):
            if reference is not None:
                ref_df = core["lire_fichier_agence"](as_file(reference))
                mapping = _enhance_mamda_mapping(core["construire_mapping_mamda"](ref_df))
            if not mapping:
                # No extra file: reuse the agency mapping saved in the Mapping tab
                # (code -> nom), inverted to the (agence -> code_agence) shape.
                agencies = core["load_mapping_agences_from_file"]()
                core["_sync_mapping_globals"](agencies)
                ref_df = pd.DataFrame([
                    {"agence": name, "code_agence": code}
                    for code, name in agencies.items()
                ])
                mapping = _enhance_mamda_mapping(core["construire_mapping_mamda"](ref_df))

        labels = {
            "cat": "CAT", "saham": "SAHAM", "mamda": "MAMDA",
            "mamdaApi": "MAMDA_API", "rma": "RMA",
        }
        prefix = labels.get(kind, "AGENCE")
        custom = re.sub(r'[\\/:*?"<>|]+', "_", customName.strip()).replace(" ", "_").upper()[:50]

        results: list[dict] = []
        produced: list[tuple[str, bytes]] = []
        processed_dfs: list[pd.DataFrame] = []
        files_info: list[dict] = []
        resultats: list[dict] = []
        rma_meta: dict[str, dict] = {}
        rma_out_names: dict[str, str] = {}
        mmyyyy = next_month_compact()

        for index, upload in enumerate(files, start=1):
            file_error = ""
            name = upload.filename or "fichier.xlsx"
            base = re.sub(r"\.(xlsx|xls|csv)$", "", name, flags=re.I).strip() or "FICHIER"
            base = re.sub(r'[\\/:*?"<>|]+', "_", base)[:50]
            source = as_file(upload)
            label = custom or base

            if kind == "cat":
                raw = core["lire_fichier_agence"](source)
                try:
                    try:
                        col = core["trouver_colonne_cat_auto"](raw, "echeance", format_date="FR")
                    except Exception:
                        col = core["trouver_colonne_cat"](raw, "echeance")
                    detected = core["detecter_format_date_agence"](raw, col) if col is not None else fmt
                    df = core["traiter_fichier_cat_assurance"](raw, detected)
                    out_bytes = as_bytes(core["to_excel_bytes_cat"](df))
                    info = {
                        "rowsIn": len(raw), "rowsOut": len(df),
                        "rowsSupprimees": len(raw) - len(df), "formatDate": detected,
                    }
                except Exception as exc:
                    file_error = str(exc)
                    df = raw.iloc[0:0].copy()
                    info = {"error": file_error}
                    out_bytes = b""

            elif kind == "saham":
                raw = core["lire_fichier_agence"](source)
                try:
                    try:
                        col_ech = core["trouver_colonne_saham"](raw, "echeance", format_date="FR")
                    except Exception:
                        col_ech = None
                    detected = core["detecter_format_date_agence"](raw, col_ech) if col_ech is not None else fmt
                    df, info = core["traiter_fichier_saham_api"](raw, detected)
                    info = {**(info or {}), "formatDate": detected}
                    out_bytes = as_bytes(core["to_excel_bytes_saham"](df))
                except Exception as exc:
                    file_error = str(exc)
                    df = raw.iloc[0:0].copy()
                    info = {"error": file_error}
                    out_bytes = b""

            elif kind == "mamda":
                if mapping is None:
                    raise ValueError("Un fichier de rÃƒÂ©fÃƒÂ©rence agence est requis pour MAMDA.")
                raw = core["lire_fichier_agence"](source)
                try:
                    try:
                        col_date = core["trouver_colonne_mamda"](raw, "date")
                        detected = core["detecter_format_date_agence"](raw, col_date) if col_date is not None else fmt
                    except Exception:
                        detected = fmt
                    df, info = core["traiter_fichier_mamda"](raw, mapping, detected)
                    info = {**(info or {}), "formatDate": detected}
                    out_bytes = as_bytes(core["to_excel_bytes_mamda"](df))
                except Exception as exc:
                    file_error = str(exc)
                    df = raw.iloc[0:0].copy()
                    info = {"error": file_error}
                    out_bytes = b""

            elif kind == "mamdaApi":
                if mapping is None:
                    raise ValueError("Un fichier de rÃƒÂ©fÃƒÂ©rence agence est requis pour MAMDA API.")
                raw, sheets = core["lire_fichier_agence_multifeuilles"](source)
                try:
                    try:
                        col = core["trouver_colonne_mamda_api"](raw, "date")
                        detected = core["detecter_format_date_agence"](raw, col) if col is not None else fmt
                    except Exception:
                        detected = fmt
                    df, info = core["traiter_fichier_mamda_api"](raw, mapping, detected)
                    out_bytes = as_bytes(core["to_excel_bytes_mamda_api"](df))
                    info = {**(info or {}), "sheets": sheets, "formatDate": detected}
                except Exception as exc:
                    file_error = str(exc)
                    df = raw.iloc[0:0].copy()
                    info = {"error": file_error, "sheets": sheets}
                    out_bytes = b""

            else:  # RMA Ã¢â‚¬â€ same pipeline as app_traitement_agence().
                # Always reload the saved agency mapping so edits made in the
                # Mapping tab are used immediately (code -> nom, ancien -> nouveau).
                core["_sync_mapping_globals"](core["load_mapping_agences_from_file"]())
                raw = core["lire_fichier_agence"](source)

                def _safe(fn, fallback):
                    try:
                        return fn()
                    except Exception:
                        return fallback

                code, nom_detecte, numero, raison_echec = _safe(
                    lambda: core["detecter_agence_depuis_police_agence"](raw),
                    (None, None, None, "Agence non dÃƒÂ©tectÃƒÂ©e"),
                )
                col_date = next(
                    (col for col in raw.columns if "date" in str(col).lower()), None
                )
                format_date = core["detecter_format_date_agence"](raw, col_date) if col_date is not None else fmt
                code_base = _safe(
                    lambda: core["extraire_code_intermediaire_pour_generation"](
                        raw, nom_detecte, code
                    ), None,
                )
                double, nouveau_code, double_details = _safe(
                    lambda: core["analyser_double_code_agence"](raw),
                    (False, None, {}),
                )
                statut_map, mapping_code, note_police, ancien_code = _safe(
                    lambda: core["verifier_mapping_codes_agence"](raw),
                    ("aucun", None, "", None),
                )
                if statut_map == "incomplet":
                    double, nouveau_code, double_details = False, None, {}
                elif statut_map == "pair" and mapping_code:
                    double = True
                    nouveau_code = mapping_code
                    double_details = {
                        "source": "mapping-ancien-nouveau",
                        "note": note_police or "",
                        "ancien_code": ancien_code or "",
                    }
                if double and nouveau_code:
                    code_base = nouveau_code
                    c2, n2 = _safe(
                        lambda: core["get_nom_agence_from_code"](nouveau_code),
                        (None, None),
                    )
                    if n2:
                        code, nom_detecte, numero = c2, n2, nouveau_code
                        raison_echec = None

                # Count police numbers that must be regenerated.
                col_pol = _safe(lambda: core["trouver_colonne_police_agence"](raw), None)
                nb_invalid = _safe(
                    lambda: int(raw[col_pol].apply(
                        core["est_police_scientifique_ou_vide"]
                    ).sum()) if col_pol is not None else len(raw), 0,
                )
                nb_ok = len(raw) - nb_invalid

                code_base_effectif = code_base
                prefixe_ancien = None
                remplacer = None
                force_regenerer = False
                if double and nouveau_code:
                    code_base_effectif = nouveau_code
                    details = double_details if isinstance(double_details, dict) else {}
                    old = str(details.get("ancien_code") or "")
                    if (
                        str(details.get("source")) == "mapping-ancien-nouveau"
                        and len(old) == 4 and len(str(nouveau_code)) == 4
                    ):
                        prefixe_ancien = old
                        remplacer = (old, str(nouveau_code))
                        nb_a_regenerer = nb_invalid
                    else:
                        force_regenerer = True
                        nb_a_regenerer = len(raw)
                else:
                    nb_a_regenerer = nb_invalid

                # Manual overrides from the UI.
                nom_agence = nom_detecte
                if agencyCode.strip():
                    c_manual, n_manual = _safe(
                        lambda: core["get_nom_agence_from_code"](agencyCode.strip()),
                        (None, None),
                    )
                    code = c_manual or agencyCode.strip()
                    nom_agence = n_manual or agencyCode.strip()
                    numero = agencyCode.strip()
                    raison_echec = None
                if codeBaseManuel.strip():
                    digits = re.sub(r"\D", "", codeBaseManuel.strip())
                    if digits:
                        code_base_effectif = digits[:4]
                if force:
                    force_regenerer = True
                    nb_a_regenerer = len(raw)
                if old_prefix and new_prefix:
                    prefixe_ancien = old_prefix
                    remplacer = (old_prefix, new_prefix)
                    force_regenerer = False

                quality = _safe(
                    lambda: core["analyser_qualite_valeurs_rma"](raw, format_date),
                    {},
                )
                if not isinstance(quality, dict):
                    quality = {}

                police_incomplete = (
                    int(quality.get("police_total", 0) or 0) > 0
                    and int(quality.get("police_invalides", 0) or 0) > 0
                )
                if police_incomplete:
                    # RMA: si NÃ‚Â° Police est incomplet, on ne modifie RIEN dans le
                    # fichier (ni dates ni autres colonnes) et on le signale.
                    df = raw.iloc[0:0].copy()
                    out_bytes = b""
                    no_output = True
                    info = {
                        "rowsIn": len(raw), "rowsOut": 0,
                        "agence": nom_agence,
                        "raisonEchec": "NÃ‚Â° police non complet",
                    }
                elif not nom_agence:
                    df = raw.iloc[0:0].copy()
                    out_bytes = b""
                    info = {
                        "rowsIn": len(raw), "rowsOut": 0, "agence": None,
                        "raisonEchec": raison_echec or "Agence non dÃƒÂ©tectÃƒÂ©e",
                    }
                else:
                    df = core["traiter_fichier_agence"](
                        raw.copy(),
                        nom_agence,
                        format_date,
                        code_base_effectif,
                        mois.strip() or datetime.now().strftime("%m"),
                        annee.strip() or datetime.now().strftime("%Y"),
                        force_regenerer,
                        remplacer_prefixe=remplacer,
                    )
                    mois_echeance = _safe(
                        lambda: core["detecter_mois_echeance_agence"](raw, format_date),
                        mmyyyy,
                    )
                    clean_nom = _safe(
                        lambda: core["nettoyer_nom_fichier_agence"](nom_agence),
                        re.sub(r"\W+", "_", nom_agence),
                    )
                    rma_out_names[name] = f"RMA_{clean_nom}_{mois_echeance}.xlsx"
                    out_bytes = as_bytes(core["to_excel_bytes_agence"](df))
                    info = {
                        "rowsIn": len(raw), "rowsOut": len(df), "agence": nom_agence,
                        "code": code, "numero": numero,
                        "codeBase": code_base_effectif,
                        "nbARegenerer": nb_a_regenerer, "nbDejaOk": nb_ok,
                        "forceRegenerer": force_regenerer,
                        "prefixeAncien": prefixe_ancien,
                    }

                info["controleQualite"] = {
                    "policeInvalides": quality.get("police_invalides", 0),
                    "policeTotal": quality.get("police_total", 0),
                    "datesInvalides": quality.get("dates_invalides", 0),
                    "datesTotal": quality.get("dates_total", 0),
                    "colonnesManquantes": _safe(
                        lambda: core["detecter_colonnes_manquantes_template_rma"](raw), []
                    ),
                    "codesDetectes": sorted(str(c) for c in _safe(
                        lambda: core["codes_detectes_dans_df"](raw), set()
                    )),
                    "mappingStatus": statut_map,
                    "mappingMessage": note_police or "",
                    "doubleCode": bool(double),
                    "nouveauCode": nouveau_code,
                }
                rma_meta[name] = {
                    "code": code, "nom": nom_agence, "numero": numero,
                    "format_date": format_date,
                    "raison_echec": raison_echec or info.get("raisonEchec", ""),
                    "note_police": note_police if statut_map == "incomplet" else None,
                    "nb_a_regenerer": nb_a_regenerer,
                    "code_base_effectif": code_base_effectif,
                }

            # NA reporting / filtering for MAMDA outputs (original behaviour).
            if kind in ("mamda", "mamdaApi") and "code_agence" in df.columns:
                na_mask = df["code_agence"].astype(str).str.upper() == "NA"
                info["naCount"] = int(na_mask.sum())
                info["naRows"] = jsonable(
                    df[na_mask].head(200).to_dict(orient="records")
                )
                # Recompute on the final dataframe: the original helper indexes
                # the pre-filter source and can lose the missing-agency list.
                if "agence" in df.columns:
                    noms = df.loc[na_mask, "agence"].astype(str).str.strip()
                    noms = noms[~noms.isin(["", "nan", "None", "NaT"])]
                    if len(noms) < int(na_mask.sum()):
                        noms = pd.concat([
                            noms,
                            pd.Series(["(agence vide)"] * (int(na_mask.sum()) - len(noms))),
                        ])
                    info["agencesManquantes"] = noms.value_counts().to_dict()
                else:
                    info["agencesManquantes"] = (info or {}).get("agences_manquantes") or {}
                if drop_na:
                    before = len(df)
                    df = df[df["code_agence"].astype(str).str.upper() != "NA"].reset_index(drop=True)
                    info["naRemoved"] = before - len(df)
                exporter = core["to_excel_bytes_mamda_api"] if kind == "mamdaApi" else core["to_excel_bytes_mamda"]
                out_bytes = as_bytes(exporter(df))

            suffix = "" if len(files) == 1 else f"_{index}"
            out_name = rma_out_names.get(name) or f"{prefix}_{label}{suffix}_{mmyyyy}.xlsx"
            police_reason = (
                "NÃ‚Â° police non complet" if kind == "rma" and str((info or {}).get("raisonEchec") or "") == "NÃ‚Â° police non complet"
                else ""
            )
            no_output = bool(file_error) or bool(police_reason) or (
                kind == "rma" and not (rma_meta.get(name) or {}).get("nom")
            )
            if no_output:
                out_name = "-"
                saved = None
            else:
                produced.append((out_name, out_bytes))
                processed_dfs.append(df.copy())
                saved = save_file(out_name, out_bytes, "xlsx")
            results.append({
                "name": name,
                **df_preview(df, 10),
                "info": jsonable(info) if isinstance(info, dict) else {},
                "file": saved,
            })
            resultats.append({
                "Source": name,
                "Agence": (rma_meta.get(name) or {}).get("nom") or "-",
                "Lignes": 0 if no_output else len(df),
                "Sortie": out_name,
                "Statut": f"Ã¢ÂÅ’ {file_error}" if file_error else (
                    f"Ã¢ÂÅ’ {police_reason}" if police_reason else (
                        "Ã¢Å¡Â Ã¯Â¸Â SANS SORTIE" if no_output else "Ã¢Å“â€¦ OK"
                    )
                ),
            })

            meta = rma_meta.get(name) or {}
            files_info.append({
                "nom_fichier": name,
                "df": raw,
                "nom_agence": meta.get("nom"),
                "format_date": meta.get("format_date", fmt),
                "raison_echec": meta.get("raison_echec", ""),
                "note_police": meta.get("note_police") or "",
                "nb_a_regenerer": meta.get("nb_a_regenerer", 0),
                "code_base_effectif": meta.get("code_base_effectif"),
                "controleQualite": (info or {}).get("controleQualite", {}),
            })

        archives: list[dict] = []
        if produced:
            zip_labels = {
                "cat": (f"CAT_{label}_{mmyyyy}" if label else f"CAT_BATCH_{mmyyyy}"),
                "saham": (f"SAHAM_API_{label}_{mmyyyy}" if label else f"SAHAM_API_BATCH_{mmyyyy}"),
                "mamda": (f"MAMDA_{label}_{mmyyyy}" if label else f"MAMDA_BATCH_{mmyyyy}"),
                "mamdaApi": (f"MAMDA_API_{label}_{mmyyyy}" if label else f"MAMDA_API_BATCH_{mmyyyy}"),
                "rma": f"RMA_{mmyyyy}",
            }
            archives.append(save_file(
                f"{zip_labels.get(kind, 'AGENCE_' + mmyyyy)}.zip",
                as_bytes(core["creer_zip_agence"](produced)), "zip",
            ))

        report = None
        final_file = None
        if files_info:
            rapport = core["construire_rapport_apres_traitement"](
                files_info, resultats, datetime.now()
            )
            by_source = {str(f.get("nom_fichier", "")): f for f in files_info}
            for row in rapport:
                control = (by_source.get(str(row.get("Fichier", ""))) or {}).get(
                    "controleQualite", {}
                )
                row["Polices invalides"] = control.get("policeInvalides", 0)
                row["Dates invalides"] = control.get("datesInvalides", 0)
                row["Colonnes manquantes"] = ", ".join(control.get("colonnesManquantes") or [])
                row["Codes dÃƒÂ©tectÃƒÂ©s"] = ", ".join(control.get("codesDetectes") or [])
                row["Ãƒâ€°tat mapping"] = control.get("mappingStatus", "")
                row["Double code"] = "oui" if control.get("doubleCode") else "non"
            report_df = pd.DataFrame(rapport)

            # Workbook with every processed sheet + the quality-control sheet.
            from openpyxl import Workbook
            from openpyxl.utils.dataframe import dataframe_to_rows as _rows

            workbook = Workbook()
            workbook.remove(workbook.active)
            for (out_name, _bytes), processed in zip(produced, processed_dfs):
                ws = workbook.create_sheet(title=out_name[:31])
                for row_values in _rows(processed, index=False, header=True):
                    ws.append(list(row_values))
            ws_quality = workbook.create_sheet(title="Controle Qualite")
            for row_values in _rows(report_df, index=False, header=True):
                ws_quality.append(list(row_values))
            buffer = io.BytesIO()
            workbook.save(buffer)
            final_file = save_file(
                f"RMA_TRAITE_CONTROLE_QUALITE_{mmyyyy}.xlsx",
                buffer.getvalue(), "xlsx",
            )

            report = {
                "rows": jsonable(rapport),
                "files": [
                    final_file,
                    save_file(
                        f"RAPPORT_RMA_{mmyyyy}.xlsx",
                        as_bytes(core["to_excel_bytes_rapport_rma"](report_df)), "xlsx",
                    ),
                    save_file(
                        f"RAPPORT_RMA_{mmyyyy}.csv",
                        report_df.to_csv(index=False).encode("utf-8-sig"), "csv",
                    ),
                ],
            }
        return {
            "ok": True, "results": results, "archives": archives,
            "report": report, "finalFile": final_file,
        }
    except Exception as exc:
        raise fail(exc) from exc


# --------------------------------------------------------------------------- #
# 4. Campaigns (GoMobile API)
# --------------------------------------------------------------------------- #

def _first(data: dict, *keys: str, default: Any = "") -> Any:
    for key in keys:
        value = data.get(key)
        if value not in (None, ""):
            return value
    return default


def _make_api(api_key: str, api_base: str = "") -> GomobileAPI:
    # Empty credentials fall back to the key saved in the admin dashboard.
    return GomobileAPI(effective_key(api_key), effective_base(api_base))


def _to_hour(value: Any, fallback: float) -> dt_time:
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = float(fallback)
    hour = int(number) % 24
    minute = int(round((number - int(number)) * 60)) % 60
    return dt_time(hour, minute)


@app.post("/api/campaigns/test")
async def campaigns_test(payload: dict) -> dict:
    try:
        api = _make_api(str(payload.get("apiKey", "")), str(payload.get("apiBase", "")))
        result = api.validate_connection()
        user = result.get("user", {}) if isinstance(result, dict) else {}
        name = _first(
            user if isinstance(user, dict) else {},
            "fullName", "name", "email", "userName", default="ClÃƒÂ© API",
        )
        return {
            "ok": True,
            "user": {"name": str(name), "raw": jsonable(user)},
            "message": "Connexion GoMobile validÃƒÂ©e",
        }
    except GomobileAPIError as exc:
        raise api_error(exc, 400) from exc
    except Exception as exc:
        raise fail(exc) from exc


@app.post("/api/campaigns/catalog")
async def campaigns_catalog(payload: dict) -> dict:
    try:
        api = _make_api(str(payload.get("apiKey", "")), str(payload.get("apiBase", "")))
        audiences, flows, dids = [], [], []
        errors: list[str] = []

        try:
            for item in api.list_audiences():
                audiences.append({
                    "id": str(_first(item, "id", "audienceId", default="")),
                    "name": str(_first(item, "name", "audienceName", default="")),
                })
        except Exception as exc:
            errors.append(f"audiences: {exc}")

        try:
            for item in api.list_flows():
                flows.append({
                    "id": str(_first(item, "id", "flowId", default="")),
                    "name": flow_label(item),
                })
        except Exception as exc:
            errors.append(f"flows: {exc}")

        try:
            for item in api.list_available_dids():
                dids.append({
                    "id": did_id(item),
                    "number": str(_first(
                        item, "number", "didNumber", "phoneNumber", "e164", "msisdn", default=""
                    )),
                })
        except Exception as exc:
            errors.append(f"dids: {exc}")

        # Some accounts expose their numbers via /dids rather than the
        # "available" endpoint. Same fallback as the original Streamlit app.
        if not dids:
            for path in ("/dids", "/dids/available"):
                try:
                    payload = api.get(path, params={"page": 1, "limit": 100})
                except Exception as exc:
                    errors.append(f"dids fallback {path}: {exc}")
                    continue
                if isinstance(payload, dict):
                    payload = (
                        payload.get("data") or payload.get("items")
                        or payload.get("dids") or payload.get("results") or []
                    )
                if isinstance(payload, list):
                    for item in payload:
                        if not isinstance(item, dict):
                            continue
                        dids.append({
                            "id": did_id(item),
                            "number": str(_first(
                                item, "number", "didNumber", "phoneNumber",
                                "e164", "msisdn", "value", default="",
                            )),
                        })
                    if dids:
                        break

        return {"ok": True, "audiences": audiences, "flows": flows, "dids": dids, "errors": errors}
    except GomobileAPIError as exc:
        raise api_error(exc, 400) from exc
    except Exception as exc:
        raise fail(exc) from exc


@app.post("/api/campaigns/launch")
async def campaigns_launch(payload: dict) -> dict:
    """Real (simplified) launch: audience Ã¢â€ â€™ ingestion Ã¢â€ â€™ campaign Ã¢â€ â€™ activation."""
    try:
        api = _make_api(str(payload.get("apiKey", "")), str(payload.get("apiBase", "")))
        steps: list[dict] = []

        list_name = str(payload.get("listName") or "LISTE").strip()
        audience_name = str(payload.get("audienceName") or list_name).strip()
        flow_id = str(payload.get("flowId") or "").strip()
        if not flow_id:
            raise ValueError("Un flow doit ÃƒÂªtre sÃƒÂ©lectionnÃƒÂ©.")

        # 1) Build the CSV payload from the contacts supplied by the UI.
        contacts = payload.get("contacts") or []
        if not isinstance(contacts, list) or not contacts:
            raise ValueError("Aucun contact TEL_GSM fourni.")
        lines = ["TEL_GSM"]
        for contact in contacts:
            phone = str(
                contact.get("TEL_GSM", "") if isinstance(contact, dict) else contact
            ).strip()
            if phone:
                lines.append(phone)
        csv_bytes = "\n".join(lines).encode("utf-8-sig")
        steps.append({"label": "Fichier contacts", "detail": f"{len(lines) - 1} numÃƒÂ©ros TEL_GSM"})

        # 2) Reuse or create the audience.
        matches = api.find_audiences_by_name(audience_name)
        audience = matches[0] if matches else None
        if audience:
            audience_id = str(audience.get("id", ""))
            steps.append({"label": "Audience", "detail": f"RÃƒÂ©utilisÃƒÂ©e Ã‚Â· {audience_id}"})
        else:
            audience = api.create_audience(
                audience_name, description=f"Audience GoMobile Studio Ã¢â‚¬â€ {list_name}"
            )
            audience_id = str(audience.get("id", ""))
            steps.append({"label": "Audience", "detail": f"CrÃƒÂ©ÃƒÂ©e Ã‚Â· {audience_id}"})
        if not audience_id:
            raise ValueError("L'API n'a pas renvoyÃƒÂ© l'ID de l'audience.")

        # 3) Upload + validate + execute ingestion.
        upload = api.upload_ingestion(f"{list_name}.csv", csv_bytes, audience_id=audience_id)
        session_id = str(
            upload.get("sessionId") or upload.get("session_id") or ""
        )
        if not session_id:
            raise ValueError("L'API n'a pas renvoyÃƒÂ© de sessionId pour l'import.")
        headers = parse_headers_from_bytes(f"{list_name}.csv", csv_bytes)
        column = 0
        for index, header in enumerate(headers):
            if str(header).strip().upper() == "TEL_GSM":
                column = index
                break
        validation = api.validate_ingestion(
            session_id, [{"column": column, "field": "primaryPhone"}]
        )
        api.wait_for_ingestion_job(api.execute_ingestion(session_id))
        steps.append({
            "label": "Contacts importÃƒÂ©s",
            "detail": f"Session {session_id} Ã‚Â· colonne {column} Ã‚Â· {jsonable(validation)[:120]}",
        })

        # 4) Resolve flow and schedule.
        flows = api.list_flows()
        flow = next(
            (item for item in flows if str(_first(item, "id", "flowId", default="")) == flow_id),
            None,
        )
        if flow is None:
            raise ValueError(f"Flow {flow_id} introuvable dans le catalogue.")

        hour = payload.get("hour", 10)
        retry_hours = payload.get("retries") or [14, 16.5]
        retry_times_dt = [_to_hour(value, 14) for value in retry_hours[:2]]
        second = retry_times_dt[0] if len(retry_times_dt) > 0 else None
        third = retry_times_dt[1] if len(retry_times_dt) > 1 else None
        schedule_raw = str(payload.get("scheduleDate") or "").strip()
        try:
            schedule_day = datetime.strptime(schedule_raw, "%Y-%m-%d").date()
        except (TypeError, ValueError):
            schedule_day = datetime.now(GOMOBILE_TIMEZONE).date()
        start_at, stop_at, retries = build_schedule(
            schedule_day,
            _to_hour(hour, 10),
            second,
            third,
            skip_past=True,
        )
        if start_at <= datetime.now(GOMOBILE_TIMEZONE):
            raise ValueError(
                f"La date de planification {schedule_day.strftime('%d/%m/%Y')} "
                "est dÃƒÂ©jÃƒÂ  passÃƒÂ©e. Choisissez une date future."
            )

        did_ids = []
        if payload.get("didId"):
            did_ids = [str(payload["didId"])]

        campaign_payload = build_campaign_payload(
            name=audience_name,
            description=f"Campagne GoMobile Studio Ã¢â‚¬â€ {list_name}",
            flow=flow,
            audience_id=audience_id,
            did_ids=did_ids,
            start_at=start_at,
            stop_at=stop_at,
            retry_times=retries,
        )
        campaign = api.create_campaign(campaign_payload)
        campaign_id = str(_first(campaign, "id", "campaignId", default=""))
        steps.append({"label": "Campagne", "detail": f"CrÃƒÂ©ÃƒÂ©e Ã‚Â· {campaign_id or 'ID inconnu'}"})

        if payload.get("activate", True) and campaign_id:
            api.activate_campaign(campaign_id)
            steps.append({"label": "Activation", "detail": "Campagne activÃƒÂ©e"})
        elif campaign_id:
            steps.append({"label": "Activation", "detail": "IgnorÃƒÂ©e (option dÃƒÂ©sactivÃƒÂ©e)"})

        return {
            "ok": True,
            "steps": steps,
            "message": f"Campagne Ã‚Â« {audience_name} Ã‚Â» lancÃƒÂ©e",
            "campaignId": campaign_id,
        }
    except GomobileAPIError as exc:
        raise api_error(exc, 400) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise fail(exc) from exc


# --------------------------------------------------------------------------- #
# 5. IN_REPORT / IN_SVI
# --------------------------------------------------------------------------- #

@app.post("/api/boa/report")
async def boa_report(
    svi: UploadFile = File(...),
    report: UploadFile = File(...),
    calls: UploadFile | None = File(None),
    audioDuration: str = Form("30"),
    treatmentDate: str = Form(""),
    prefix: str = Form(""),
) -> dict:
    try:
        svi_name = svi.filename or "OUT_SVI.txt"
        svi_content = (await svi.read()).decode("utf-8", errors="replace")
        report_content = (await report.read()).decode("utf-8", errors="replace")

        svi_records = core["parse_out_svi"](svi_content)
        report_rows = core["parse_out_report"](report_content)

        call_records: list[dict] = []
        if calls is not None:
            call_bytes = await calls.read()
            call_file = io.BytesIO(call_bytes)
            call_file.name = calls.filename or "calls.csv"
            call_records = core["load_call_records"](call_file)

        try:
            audio = float(audioDuration)
        except (TypeError, ValueError):
            audio = 30.0
        name_prefix = (prefix or "").strip() or core["extract_filename_prefix"](svi_name)
        date_match = re.search(r"(\d{8})", svi_name)
        date_compact = date_match.group(1) if date_match else datetime.now().strftime("%Y%m%d")

        result_report = core["generate_in_report"](
            svi_records,
            report_rows,
            call_records,
            audio,
            treatmentDate or None,
            name_prefix,
            date_compact,
        )
        result_svi = core["generate_in_svi"](
            svi_records,
            call_records,
            date_compact,
            name_prefix,
            date_compact,
        )

        files = []
        for result, kind in ((result_report, "report"), (result_svi, "svi")):
            content = str(result.get("content") or "")
            data = content.encode("utf-8")
            entry = save_file(str(result.get("filename") or f"IN_{kind}.txt"), data, "txt")
            entry["content"] = "\n".join(content.splitlines()[:40])
            entry["kind"] = kind
            entry["recordCount"] = int(result.get("recordCount") or 0)
            files.append(entry)

        return {
            "ok": True,
            "files": files,
            "stats": jsonable(result_report.get("stats") or {}),
        }
    except Exception as exc:
        raise fail(exc) from exc


# --------------------------------------------------------------------------- #
# Static SPA fallback (when served behind nginx the API is proxied anyway)
# --------------------------------------------------------------------------- #

@app.get("/")
def root() -> dict:
    return {
        "ok": True,
        "service": "GoMobile Studio API",
        "docs": "/docs",
    }
