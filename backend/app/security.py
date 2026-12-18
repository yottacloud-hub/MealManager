"""Sessions (JWT en cookie httpOnly), mots de passe locaux et jetons d'API."""
import hashlib
import hmac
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
def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(COOKIE_NAME)
    if token:
        try:
            data = jwt.decode(token, _SECRET, algorithms=["HS256"])
            # seules les sessions complètes (après double authentification) sont acceptées
            if data.get("typ", "session") == "session":
                user = db.get(User, int(data["sub"]))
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
