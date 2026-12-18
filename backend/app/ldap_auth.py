"""Authentification Active Directory via LDAP / LDAPS."""
import logging
import ssl
import threading
import time
from dataclasses import dataclass

from ldap3 import NONE, SIMPLE, SUBTREE, Connection, Server, Tls
from ldap3.core.exceptions import (
    LDAPCommunicationError,
    LDAPException,
    LDAPSessionTerminatedByServerError,
    LDAPSocketOpenError,
)
from ldap3.utils.conv import escape_filter_chars

from .config import get_settings

log = logging.getLogger("mealmanager.ldap")
# Règle LDAP_MATCHING_RULE_IN_CHAIN : gère les groupes imbriqués d'AD
IN_CHAIN = "1.2.840.113556.1.4.1941"


@dataclass
class LdapUser:
    username: str
    display_name: str
    email: str
    is_admin: bool


class LdapError(Exception):
    pass


def ldap_urls() -> list[str]:
    """LDAP_URL accepte plusieurs contrôleurs séparés par des virgules (redondance)."""
    return [u.strip() for u in get_settings().ldap_url.split(",") if u.strip()]


def _make_server(url: str) -> Server:
    s = get_settings()
    secure = url.lower().startswith("ldaps")
    tls = None
    if secure:
        tls = Tls(
            validate=ssl.CERT_REQUIRED if s.ldap_tls_verify else ssl.CERT_NONE,
            ca_certs_file=s.ldap_ca_file or None,
        )
    return Server(url, use_ssl=secure, tls=tls, get_info=NONE, connect_timeout=s.ldap_timeout)


# Bascule entre contrôleurs : un serveur injoignable passe en fin de liste pendant
# DOWN_SECONDS, mais reste essayé en dernier recours (jamais exclu totalement).
DOWN_SECONDS = 300
NETWORK_ERRORS = (LDAPSocketOpenError, LDAPCommunicationError, LDAPSessionTerminatedByServerError)
_down_until: dict[str, float] = {}
_lock = threading.Lock()


def _ordered_urls() -> list[str]:
    now = time.monotonic()
    urls = ldap_urls()
    with _lock:
        return [u for u in urls if _down_until.get(u, 0) <= now] + [u for u in urls if _down_until.get(u, 0) > now]


def _mark(url: str, up: bool) -> None:
    with _lock:
        if up:
            _down_until.pop(url, None)
        else:
            _down_until[url] = time.monotonic() + DOWN_SECONDS


def _in_group(conn: Connection, user_dn: str, group_dn: str) -> bool:
    s = get_settings()
    flt = f"(&(distinguishedName={escape_filter_chars(user_dn)})(memberOf:{IN_CHAIN}:={escape_filter_chars(group_dn)}))"
    conn.search(s.ldap_base_dn, flt, SUBTREE, attributes=["cn"])
    return len(conn.entries) > 0


def authenticate(username: str, password: str) -> LdapUser | None:
    """Retourne l'utilisateur si identifiants valides ET membre du groupe autorisé."""
    s = get_settings()
    if not s.ldap_enabled or not password:
        return None
    username = username.strip()
    if "\\" in username:  # DOMAINE\user
        username = username.split("\\", 1)[1]
    if "@" in username:  # user@domaine
        username = username.split("@", 1)[0]
    urls = _ordered_urls()
    if not urls:
        raise LdapError("LDAP_URL est vide")
    last_exc: Exception | None = None
    for url in urls:
        try:
            user = _authenticate_on(_make_server(url), username, password)
            _mark(url, True)
            return user
        except NETWORK_ERRORS as exc:
            log.warning("Contrôleur %s injoignable (%s), essai du suivant", url, exc)
            _mark(url, False)
            last_exc = exc
        except LDAPException as exc:
            log.warning("Erreur LDAP sur %s: %s", url, exc)
            raise LdapError(str(exc)) from exc
    raise LdapError(f"Aucun contrôleur joignable : {last_exc}")


def _authenticate_on(server: Server, username: str, password: str) -> LdapUser | None:
    s = get_settings()
    # 1) connexion de recherche : compte de service, ou l'utilisateur lui-même via UPN
    if s.ldap_bind_dn:
        search_conn = Connection(server, s.ldap_bind_dn, s.ldap_bind_password,
                                 authentication=SIMPLE, receive_timeout=s.ldap_timeout)
    else:
        upn = f"{username}@{s.ldap_upn_suffix}" if s.ldap_upn_suffix else username
        search_conn = Connection(server, upn, password, authentication=SIMPLE,
                                 receive_timeout=s.ldap_timeout)
    if not search_conn.bind():
        if s.ldap_bind_dn:
            log.warning("Refus LDAP : le compte de service %s est refusé (%s)", s.ldap_bind_dn,
                        search_conn.result.get("message", ""))
            raise LdapError("Échec de connexion du compte de service LDAP")
        log.warning("Refus LDAP pour %s : mot de passe refusé (bind UPN %s)", username, upn)
        return None
    search_conn.search(
        s.ldap_base_dn,
        s.ldap_user_filter.format(username=escape_filter_chars(username)),
        SUBTREE,
        attributes=["sAMAccountName", "displayName", "mail", "userPrincipalName"],
    )
    if len(search_conn.entries) != 1:
        log.warning("Refus LDAP pour %s : %d compte(s) trouvé(s) sous %s avec le filtre %s", username,
                    len(search_conn.entries), s.ldap_base_dn, s.ldap_user_filter)
        return None
    entry = search_conn.entries[0]
    user_dn = entry.entry_dn

    # 2) vérification du mot de passe de l'utilisateur
    if s.ldap_bind_dn:
        user_conn = Connection(server, user_dn, password, authentication=SIMPLE,
                               receive_timeout=s.ldap_timeout)
        if not user_conn.bind():
            log.warning("Refus LDAP pour %s : mot de passe refusé par l'AD (%s)", username,
                        user_conn.result.get("message", ""))
            return None
        user_conn.unbind()

    # 3) groupes
    if s.ldap_allowed_group and not _in_group(search_conn, user_dn, s.ldap_allowed_group):
        log.warning("Refus LDAP pour %s : pas membre du groupe %s", username, s.ldap_allowed_group)
        return None
    is_admin = bool(s.ldap_admin_group) and _in_group(search_conn, user_dn, s.ldap_admin_group)
    search_conn.unbind()

    def attr(name: str) -> str:
        v = entry[name].value if name in entry else None
        return str(v) if v else ""

    return LdapUser(
        username=(attr("sAMAccountName") or username).lower(),
        display_name=attr("displayName") or username,
        email=attr("mail"),
        is_admin=is_admin,
    )


def test_connection() -> tuple[bool, str]:
    """Teste chaque contrôleur séparément et résume le résultat."""
    s = get_settings()
    if not s.ldap_enabled:
        return False, "LDAP désactivé"
    urls = ldap_urls()
    if not urls:
        return False, "LDAP_URL est vide"
    results = []
    for url in urls:
        host = url.split("://", 1)[-1]
        try:
            if s.ldap_bind_dn:
                c = Connection(_make_server(url), s.ldap_bind_dn, s.ldap_bind_password,
                               receive_timeout=s.ldap_timeout)
                ok = c.bind()
                c.unbind()
                results.append((ok, f"{host} : {'OK' if ok else 'échec du compte de service'}"))
            else:
                c = Connection(_make_server(url), receive_timeout=s.ldap_timeout)
                c.open()
                c.unbind()
                results.append((True, f"{host} : joignable"))
        except LDAPException as exc:
            results.append((False, f"{host} : {exc}"))
    return any(ok for ok, _ in results), " · ".join(m for _, m in results)
