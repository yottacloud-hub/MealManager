"""Double authentification TOTP (RFC 6238), compatible Google/Microsoft Authenticator."""
import hashlib
import hmac
import secrets
import time

import pyotp

from .config import get_settings
from .models import User

DIGITS = 6
PERIOD = 30


def new_secret() -> str:
    return pyotp.random_base32()


def provisioning_uri(user: User, secret: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=user.username, issuer_name=get_settings().app_name)


def _clean(code: str) -> str:
    return "".join(c for c in code if c.isalnum()).upper()


def verify_totp(secret: str, code: str, last_step: int = 0) -> int | None:
    """Retourne le pas de temps accepté (±30 s de tolérance), ou None.
    Un code déjà utilisé (pas <= last_step) est refusé : pas de rejeu."""
    code = _clean(code)
    if not secret or len(code) != DIGITS or not code.isdigit():
        return None
    totp = pyotp.TOTP(secret)
    now = int(time.time()) // PERIOD
    for step in (now, now - 1, now + 1):
        if step > last_step and hmac.compare_digest(totp.generate_otp(step), code):
            return step
    return None


def _hash(code: str) -> str:
    return hashlib.sha256(_clean(code).encode()).hexdigest()


def new_recovery_codes(n: int = 10) -> tuple[list[str], list[str]]:
    """(codes à afficher une seule fois, empreintes à stocker)"""
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes = []
    for _ in range(n):
        raw = "".join(secrets.choice(alphabet) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
    return codes, [_hash(c) for c in codes]


def use_recovery_code(user: User, code: str) -> bool:
    h = _hash(code)
    remaining = list(user.mfa_recovery or [])
    for stored in remaining:
        if hmac.compare_digest(stored, h):
            remaining.remove(stored)
            user.mfa_recovery = remaining
            return True
    return False


def check_code(user: User, code: str) -> bool:
    """Vérifie un code TOTP ou un code de secours, et met à jour l'utilisateur."""
    step = verify_totp(user.mfa_secret, code, user.mfa_last_step or 0)
    if step is not None:
        user.mfa_last_step = step
        return True
    return len(_clean(code)) == 10 and use_recovery_code(user, code)
