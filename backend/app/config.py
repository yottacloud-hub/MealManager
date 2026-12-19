"""Configuration, entièrement pilotée par variables d'environnement."""
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "MealManager"
    data_dir: Path = Path("/data")
    static_dir: Path = Path(__file__).resolve().parent.parent / "static"
    secret_key: str = ""
    session_days: int = 30
    # "auto" = cookie Secure si la requête arrive en HTTPS (via le reverse proxy)
    cookie_secure: str = "auto"
    timezone: str = "Europe/Paris"

    # Double authentification obligatoire pour tous les comptes
    mfa_required: bool = False

    # Compte local de secours (utile pour la 1re config ou si l'AD est injoignable)
    admin_username: str = ""
    admin_password: str = ""
    # true : le compte local n'est accepté que depuis le réseau local, sans double authentification
    admin_local_only: bool = False
    admin_allowed_networks: str = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8,::1/128,fc00::/7,fe80::/10"

    # --- Active Directory / LDAP ---
    ldap_enabled: bool = False
    ldap_url: str = ""  # ex: ldaps://dc01.maison.local:636
    ldap_base_dn: str = ""  # ex: DC=maison,DC=local
    ldap_bind_dn: str = ""  # compte de service (facultatif)
    ldap_bind_password: str = ""
    ldap_upn_suffix: str = ""  # ex: maison.local (si pas de compte de service)
    ldap_user_filter: str = "(&(objectClass=user)(sAMAccountName={username}))"
    ldap_allowed_group: str = ""  # DN du groupe autorisé (vide = tous)
    ldap_admin_group: str = ""  # DN du groupe admin
    ldap_tls_verify: bool = True
    ldap_ca_file: str = ""
    ldap_timeout: int = 5

    @property
    def db_path(self) -> Path:
        return self.data_dir / "mealmanager.db"

    @property
    def images_dir(self) -> Path:
        return self.data_dir / "images"

    def resolved_secret(self) -> str:
        if self.secret_key:
            return self.secret_key
        f = self.data_dir / "secret.key"
        if f.exists():
            return f.read_text().strip()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        key = secrets.token_urlsafe(48)
        f.write_text(key)
        f.chmod(0o600)
        return key


@lru_cache
def get_settings() -> Settings:
    return Settings()
