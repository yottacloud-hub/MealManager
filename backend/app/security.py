"""Sessions (JWT en cookie httpOnly), mots de passe locaux et jetons d'API."""
import hashlib
import hmac
import ipaddress
import os
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import ApiToken, User

COOKIE_NAME = "mm_session"
settings = get_settings()
_SECRET = settings.resolved_secret()


# ---------- mots de passe (scrypt, sans dépendance externe) ----------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt_hex, dk_hex = stored.split("$")
        if algo != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1)
        return hmac.compare_digest(dk.hex(), dk_hex)
    except ValueError:
        return False


# ---------- sessions ----------
def create_session_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user.id), "typ": "session", "iat": now,
               "exp": now + timedelta(days=settings.session_days)}
    return jwt.encode(payload, _SECRET, algorithm="HS256")


def create_mfa_token(user: User) -> str:
    """Jeton court (5 min) entre le mot de passe et le code : n'ouvre PAS de session."""
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user.id), "typ": "mfa", "iat": now, "exp": now + timedelta(minutes=5)}
    return jwt.encode(payload, _SECRET, algorithm="HS256")


def user_from_mfa_token(db: Session, token: str) -> User | None:
    try:
        data = jwt.decode(token, _SECRET, algorithms=["HS256"])
        if data.get("typ") != "mfa":
            return None
        return db.get(User, int(data["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def set_session_cookie(response, request: Request, token: str) -> None:
    secure = (
        request.url.scheme == "https"
        if settings.cookie_secure == "auto"
        else settings.cookie_secure.lower() in ("1", "true", "yes")
    )
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=secure,
        samesite="lax",
        path="/",
    )


# ---------- jetons d'API (Home Assistant, calendrier) ----------
def new_api_token() -> tuple[str, str, str]:
    raw = "mm_" + secrets.token_urlsafe(32)
    return raw, hashlib.sha256(raw.encode()).hexdigest(), raw[:10]


def user_from_api_token(db: Session, raw: str) -> User | None:
    h = hashlib.sha256(raw.encode()).hexdigest()
    tok = db.scalar(select(ApiToken).where(ApiToken.token_hash == h))
    if not tok:
        return None
    tok.last_used = datetime.now(timezone.utc)
    db.commit()
    return db.get(User, tok.user_id)


# ---------- dépendances ----------
# ---------- compte local limité au réseau local ----------
def local_only(user: User) -> bool:
    """Compte local (admin de secours) avec ADMIN_LOCAL_ONLY : réseau local uniquement, sans MFA."""
    return get_settings().admin_local_only and user.source == "local"


def request_is_local(request: Request) -> tuple[bool, str]:
    """(IP du client dans les réseaux autorisés ?, IP vue).

    L'IP est celle qu'uvicorn déduit de X-Forwarded-For en ne faisant confiance qu'aux proxies de
    FORWARDED_ALLOW_IPS. Toute requête passée par un proxy est refusée si on ne peut pas s'y fier :
    - « * » : n'importe qui pourrait écrire une fausse IP locale dans l'en-tête ;
    - proxy absent de la liste : uvicorn ignore l'en-tête et l'IP vue est celle du proxy lui-même,
      souvent privée : sans ce contrôle, tout Internet passerait pour le réseau local.
    """
    ip = request.client.host if request.client else ""
    trusted = os.environ.get("FORWARDED_ALLOW_IPS", "127.0.0.1,::1").strip()
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        if trusted == "*":
            return False, f"{ip}, transmise par un proxy non déclaré : FORWARDED_ALLOW_IPS vaut « * »"
        # proxy de confiance : uvicorn a remplacé l'IP par l'une de celles de l'en-tête
        hops = {h.strip().strip("[]").rsplit(":", 1)[0] if h.count(":") == 1 else h.strip().strip("[]")
                for h in forwarded.split(",")}
        if ip not in hops:
            return False, f"proxy {ip} absent de FORWARDED_ALLOW_IPS"
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False, ip
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    for net in get_settings().admin_allowed_networks.split(","):
        try:
            if net.strip() and addr in ipaddress.ip_network(net.strip(), strict=False):
                return True, ip
        except ValueError:
            continue
    return False, ip


LOCAL_ONLY_MSG = "Ce compte ne peut se connecter que depuis le réseau local"


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE_NAME)
    if token:
        try:
            data = jwt.decode(token, _SECRET, algorithms=["HS256"])
            # seules les sessions complètes (après double authentification) sont acceptées
            if data.get("typ", "session") == "session":
                user = db.get(User, int(data["sub"]))
                if user and local_only(user) and not request_is_local(request)[0]:
                    # session ouverte en local puis réutilisée depuis l'extérieur
                    raise HTTPException(status.HTTP_401_UNAUTHORIZED, LOCAL_ONLY_MSG)
                if user:
                    return user
        except (jwt.PyJWTError, KeyError, ValueError):
            pass
    # Les jetons d'API ne sont PAS acceptés ici : ils ne servent qu'aux points d'accès
    # Home Assistant et calendrier (lecture des menus).
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Non authentifié")


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Réservé aux administrateurs")
    return user


# ---------- anti brute-force très simple ----------
class RateLimiter:
    def __init__(self, max_attempts: int = 8, window: int = 300):
        self.max, self.window = max_attempts, window
        self.hits: dict[str, deque] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.max:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Trop de tentatives, réessayez plus tard")

    def fail(self, key: str) -> None:
        self.hits[key].append(time.monotonic())

    def reset(self, key: str) -> None:
        self.hits.pop(key, None)


login_limiter = RateLimiter()
