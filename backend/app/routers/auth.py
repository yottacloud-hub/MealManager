import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ldap_auth, mfa
from ..config import get_settings
from ..db import get_db
from ..models import User
from ..schemas import LoginIn, MfaCodeIn, MfaSetupIn, UserOut
from ..security import (
    COOKIE_NAME,
    LOCAL_ONLY_MSG,
    RateLimiter,
    create_mfa_token,
    create_session_token,
    current_user,
    local_only,
    login_limiter,
    request_is_local,
    set_session_cookie,
    user_from_mfa_token,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("mealmanager.auth")
mfa_limiter = RateLimiter(max_attempts=6, window=300)


@router.get("/config")
def auth_config():
    s = get_settings()
    return {"ldap": s.ldap_enabled, "app_name": s.app_name, "mfa_required": s.mfa_required}


def _open_session(user: User, request: Request, response: Response, db: Session) -> UserOut:
    user.last_login = datetime.now(timezone.utc)
    db.commit()
    set_session_cookie(response, request, create_session_token(user))
    return UserOut.model_validate(user)


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "?"
    key = f"{ip}:{body.username.lower()}"
    login_limiter.check(key)
    uname = body.username.strip().lower()

    user = None
    local = db.scalar(select(User).where(User.username == uname, User.source == "local"))
    if local and local_only(local):
        ok, seen = request_is_local(request)
        if not ok:  # refusé avant même de vérifier le mot de passe
            login_limiter.fail(key)
            log.warning("Connexion du compte local %s refusée depuis %s (hors réseau local)", uname, seen)
            raise HTTPException(403, f"{LOCAL_ONLY_MSG} (adresse vue : {seen or 'inconnue'})")
    if local and verify_password(body.password, local.password_hash):
        user = local
    elif not local:
        try:
            info = ldap_auth.authenticate(body.username, body.password)
        except ldap_auth.LdapError:
            raise HTTPException(503, "Annuaire Active Directory injoignable")
        if info:
            user = db.scalar(select(User).where(User.username == info.username))
            if not user:
                user = User(username=info.username, source="ldap")
                db.add(user)
            user.display_name = info.display_name
            user.email = info.email
            user.is_admin = info.is_admin
    if not user:
        login_limiter.fail(key)
        log.info("Échec de connexion pour %s depuis %s", uname, ip)
        raise HTTPException(401, "Identifiant ou mot de passe incorrect")

    login_limiter.reset(key)
    db.commit()
    if local_only(user):  # limité au réseau local : pas de double authentification
        return _open_session(user, request, response, db)
    # Mot de passe correct : deuxième étape si la double authentification est active ou exigée.
    if user.mfa_enabled:
        return {"mfa_required": True, "mfa_token": create_mfa_token(user)}
    if get_settings().mfa_required:
        return {"mfa_setup_required": True, "mfa_token": create_mfa_token(user)}
    return _open_session(user, request, response, db)


@router.post("/mfa", response_model=UserOut)
def login_mfa(body: MfaCodeIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """Deuxième étape de connexion : code de l'application ou code de secours."""
    user = user_from_mfa_token(db, body.mfa_token or "")
    if not user or not user.mfa_enabled:
        raise HTTPException(401, "Session de connexion expirée, recommencez")
    key = f"mfa:{user.id}"
    mfa_limiter.check(key)
    if not mfa.check_code(user, body.code):
        mfa_limiter.fail(key)
        db.commit()
        raise HTTPException(401, "Code incorrect")
    mfa_limiter.reset(key)
    return _open_session(user, request, response, db)


# ---------------- Activation / gestion ----------------
def _enrolling_user(request: Request, db: Session, mfa_token: str | None) -> tuple[User, bool]:
    """Utilisateur en cours d'activation : soit connecté, soit à l'étape de connexion
    (activation imposée par MFA_REQUIRED). Retourne (utilisateur, via_connexion)."""
    if mfa_token:
        user = user_from_mfa_token(db, mfa_token)
        if not user or user.mfa_enabled:
            raise HTTPException(401, "Session de connexion expirée, recommencez")
        return user, True
    return current_user(request, db), False


@router.post("/mfa/setup")
def mfa_setup(body: MfaSetupIn, request: Request, db: Session = Depends(get_db)):
    user, _ = _enrolling_user(request, db, body.mfa_token)
    if local_only(user):
        raise HTTPException(403, "Ce compte est limité au réseau local : la double authentification ne s'applique pas")
    if user.mfa_enabled:
        raise HTTPException(409, "La double authentification est déjà active")
    secret = mfa.new_secret()
    user.mfa_pending_secret = secret
    db.commit()
    return {"secret": secret, "uri": mfa.provisioning_uri(user, secret)}


@router.post("/mfa/enable")
def mfa_enable(body: MfaCodeIn, request: Request, response: Response, db: Session = Depends(get_db)):
    user, via_login = _enrolling_user(request, db, body.mfa_token)
    if user.mfa_enabled:
        raise HTTPException(409, "La double authentification est déjà active")
    key = f"mfa:{user.id}"
    mfa_limiter.check(key)
    step = mfa.verify_totp(user.mfa_pending_secret, body.code)
    if step is None:
        mfa_limiter.fail(key)
        raise HTTPException(400, "Code incorrect : vérifiez l'heure du téléphone et réessayez")
    mfa_limiter.reset(key)
    codes, hashes = mfa.new_recovery_codes()
    user.mfa_secret, user.mfa_pending_secret = user.mfa_pending_secret, ""
    user.mfa_enabled, user.mfa_last_step, user.mfa_recovery = True, step, hashes
    db.commit()
    log.info("Double authentification activée pour %s", user.username)
    out = {"recovery_codes": codes}
    if via_login:
        out["user"] = _open_session(user, request, response, db).model_dump()
    return out


@router.post("/mfa/disable", response_model=UserOut)
def mfa_disable(body: MfaCodeIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if get_settings().mfa_required:
        raise HTTPException(403, "La double authentification est obligatoire sur ce serveur")
    key = f"mfa:{user.id}"
    mfa_limiter.check(key)
    if not user.mfa_enabled or not mfa.check_code(user, body.code):
        mfa_limiter.fail(key)
        db.commit()
        raise HTTPException(400, "Code incorrect")
    _reset_mfa(user)
    db.commit()
    log.info("Double authentification désactivée par %s", user.username)
    return user


@router.post("/mfa/recovery-codes")
def mfa_new_recovery(body: MfaCodeIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    key = f"mfa:{user.id}"
    mfa_limiter.check(key)
    if not user.mfa_enabled or not mfa.check_code(user, body.code):
        mfa_limiter.fail(key)
        db.commit()
        raise HTTPException(400, "Code incorrect")
    codes, hashes = mfa.new_recovery_codes()
    user.mfa_recovery = hashes
    db.commit()
    return {"recovery_codes": codes}


@router.get("/mfa/status")
def mfa_status(user: User = Depends(current_user)):
    if local_only(user):
        return {"enabled": False, "recovery_left": 0, "required": False, "local_only": True}
    return {"enabled": user.mfa_enabled, "recovery_left": len(user.mfa_recovery or []),
            "required": get_settings().mfa_required, "local_only": False}


def _reset_mfa(user: User) -> None:
    user.mfa_enabled = False
    user.mfa_secret = user.mfa_pending_secret = ""
    user.mfa_recovery = []
    user.mfa_last_step = 0


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user
