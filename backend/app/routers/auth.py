import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import ldap_auth
from ..config import get_settings
from ..db import get_db
from ..models import User
from ..schemas import LoginIn, UserOut
from ..security import (
    COOKIE_NAME,
    create_session_token,
    current_user,
    login_limiter,
    set_session_cookie,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("mealmanager.auth")


@router.get("/config")
def auth_config():
    s = get_settings()
    return {"ldap": s.ldap_enabled, "app_name": s.app_name}


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else "?"
    key = f"{ip}:{body.username.lower()}"
    login_limiter.check(key)
    uname = body.username.strip().lower()

    user = None
    local = db.scalar(select(User).where(User.username == uname, User.source == "local"))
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
    user.last_login = datetime.now(timezone.utc)
    db.commit()
    set_session_cookie(response, request, create_session_token(user))
    return user


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user
