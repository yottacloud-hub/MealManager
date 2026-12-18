"""Home Assistant, calendrier ICS, jetons d'API, réglages et sauvegarde."""
import io
import sqlite3
import tempfile
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import app_settings, ldap_auth
from ..config import get_settings
from ..db import get_db
from ..models import ApiToken, MealPlanEntry, User
from ..schemas import SLOTS, AppSettingsIn, AppSettingsOut, TokenIn, TokenOut
from ..security import admin_user, current_user, new_api_token, user_from_api_token
from ..version import BUILT_AT, COMMIT, VERSION
from .planner import entries_between

router = APIRouter(prefix="/api", tags=["intégrations"])
SLOT_LABELS = {"breakfast": "Petit-déjeuner", "lunch": "Déjeuner", "snack": "Goûter", "dinner": "Dîner"}
SLOT_HOURS = {"breakfast": (8, 0), "lunch": (12, 30), "snack": (16, 30), "dinner": (19, 30)}


def today() -> date:
    return datetime.now(ZoneInfo(get_settings().timezone)).date()


def token_user(request: Request, db: Session = Depends(get_db)) -> User:
    raw = request.query_params.get("token", "")
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        raw = auth[7:].strip()
    user = user_from_api_token(db, raw) if raw else None
    if not user:
        raise HTTPException(401, "Jeton d'API invalide")
    return user


def _require(db: Session, feature: str) -> None:
    if not app_settings.get_all(db).get(feature):
        raise HTTPException(404, "Intégration désactivée dans les réglages")


def _label(e: MealPlanEntry) -> str:
    return e.recipe.name if e.recipe else e.title


# ---------------- Home Assistant ----------------
@router.get("/integrations/home-assistant")
def home_assistant(request: Request, db: Session = Depends(get_db), _: User = Depends(token_user)):
    _require(db, "home_assistant")
    t = today()
    entries = entries_between(db, t, t + timedelta(days=6))
    base = str(request.base_url).rstrip("/")

    def day_info(d: date) -> dict:
        info: dict = {"date": d.isoformat()}
        for e in (x for x in entries if x.day == d):
            info.setdefault(e.slot, _label(e))
            if e.recipe and e.recipe.image:
                info.setdefault(f"{e.slot}_image", f"{base}/media/{e.recipe.image}")
            if e.recipe:
                info.setdefault(f"{e.slot}_url", f"{base}/recettes/{e.recipe.id}")
        return info

    today_info = day_info(t)
    return {
        "state": today_info.get("dinner") or today_info.get("lunch") or "Rien de prévu",
        "today": today_info,
        "tomorrow": day_info(t + timedelta(days=1)),
        "week": [
            {"date": e.day.isoformat(), "slot": e.slot, "slot_label": SLOT_LABELS[e.slot], "meal": _label(e)}
            for e in entries
        ],
    }


# ---------------- Calendrier ICS (iPhone, Google, Home Assistant) ----------------
def _ics_escape(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


@router.get("/integrations/calendar.ics")
def calendar(request: Request, db: Session = Depends(get_db), _: User = Depends(token_user)):
    _require(db, "calendar")
    s = get_settings()
    tz = ZoneInfo(s.timezone)
    t = today()
    base = str(request.base_url).rstrip("/")
    now = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MealManager//FR", "CALSCALE:GREGORIAN",
             f"X-WR-CALNAME:{_ics_escape(s.app_name)} – Repas", "X-PUBLISHED-TTL:PT1H"]
    for e in entries_between(db, t - timedelta(days=14), t + timedelta(days=42)):
        h, m = SLOT_HOURS[e.slot]
        start = datetime(e.day.year, e.day.month, e.day.day, h, m, tzinfo=tz).astimezone(timezone.utc)
        end = start + timedelta(hours=1)
        desc = e.note
        if e.recipe:
            desc = (desc + "\n" if desc else "") + f"{base}/recettes/{e.recipe.id}"
        lines += ["BEGIN:VEVENT", f"UID:meal-{e.id}@mealmanager", f"DTSTAMP:{now}",
                  f"DTSTART:{start:%Y%m%dT%H%M%SZ}", f"DTEND:{end:%Y%m%dT%H%M%SZ}",
                  f"SUMMARY:{_ics_escape(SLOT_LABELS[e.slot] + ' · ' + _label(e))}",
                  f"DESCRIPTION:{_ics_escape(desc)}", "TRANSP:TRANSPARENT", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return Response("\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8")


# ---------------- Jetons d'API ----------------
@router.get("/tokens", response_model=list[TokenOut])
def list_tokens(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return db.scalars(select(ApiToken).where(ApiToken.user_id == user.id).order_by(ApiToken.id)).all()


@router.post("/tokens", status_code=201)
def create_token(body: TokenIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    raw, h, prefix = new_api_token()
    tok = ApiToken(name=body.name.strip(), token_hash=h, prefix=prefix, user_id=user.id)
    db.add(tok)
    db.commit()
    return {"token": raw, **TokenOut.model_validate(tok).model_dump(mode="json")}


@router.delete("/tokens/{tid}", status_code=204)
def delete_token(tid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    tok = db.get(ApiToken, tid)
    if tok and tok.user_id == user.id:
        db.delete(tok)
        db.commit()


# ---------------- Réglages de la maison ----------------
@router.get("/settings", response_model=AppSettingsOut)
def read_settings(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return app_settings.get_all(db)


@router.put("/settings", response_model=AppSettingsOut)
def write_settings(body: AppSettingsIn, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    data = body.model_dump(exclude_none=True)
    if "slots" in data:
        data["slots"] = [s for s in SLOTS if s in data["slots"]] or ["dinner"]
    for k, v in data.items():
        app_settings.set_value(db, k, v)
    db.commit()
    return app_settings.get_all(db)


# ---------------- Administration ----------------
@router.get("/admin/info")
def admin_info(db: Session = Depends(get_db), _: User = Depends(admin_user)):
    s = get_settings()
    users = db.scalars(select(User).order_by(User.username)).all()
    return {
        "version": VERSION,
        "ldap_enabled": s.ldap_enabled,
        "ldap_url": s.ldap_url,
        "users": [{"username": u.username, "display_name": u.display_name, "is_admin": u.is_admin,
                   "source": u.source, "last_login": u.last_login, "mfa_enabled": u.mfa_enabled}
                  for u in users],
        "mfa_required": s.mfa_required,
    }


@router.post("/admin/users/{username}/mfa-reset")
def admin_mfa_reset(username: str, db: Session = Depends(get_db), admin: User = Depends(admin_user)):
    """Téléphone perdu sans code de secours : l'administrateur réinitialise la double authentification."""
    from .auth import _reset_mfa, log
    u = db.scalar(select(User).where(User.username == username))
    if not u:
        raise HTTPException(404, "Utilisateur inconnu")
    _reset_mfa(u)
    db.commit()
    log.warning("Double authentification de %s réinitialisée par %s", u.username, admin.username)
    return {"ok": True}


@router.post("/admin/ldap-test")
def ldap_test(_: User = Depends(admin_user)):
    ok, msg = ldap_auth.test_connection()
    return {"ok": ok, "message": msg}


@router.get("/admin/backup")
def backup(_: User = Depends(admin_user)):
    """Archive ZIP cohérente : base SQLite + images."""
    s = get_settings()
    buf = io.BytesIO()
    with tempfile.TemporaryDirectory() as tmp:
        snap = Path(tmp) / "mealmanager.db"
        src = sqlite3.connect(s.db_path)
        dst = sqlite3.connect(snap)
        src.backup(dst)
        dst.close()
        src.close()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(snap, "mealmanager.db")
            for img in s.images_dir.glob("*"):
                z.write(img, f"images/{img.name}")
    buf.seek(0)
    name = f"mealmanager-{datetime.now():%Y%m%d-%H%M}.zip"
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/version")
def version():
    return {"version": VERSION, "commit": COMMIT, "built_at": BUILT_AT or None}
