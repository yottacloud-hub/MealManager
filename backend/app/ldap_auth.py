"""Authentification Active Directory via LDAP / LDAPS."""
import logging
import ssl
from dataclasses import dataclass

from ldap3 import NONE, SIMPLE, SUBTREE, Connection, Server, Tls
from ldap3.core.exceptions import LDAPException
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


def _server() -> Server:
    s = get_settings()
    tls = None
    if s.ldap_url.lower().startswith("ldaps"):
        tls = Tls(
            validate=ssl.CERT_REQUIRED if s.ldap_tls_verify else ssl.CERT_NONE,
            ca_certs_file=s.ldap_ca_file or None,
        )
    return Server(s.ldap_url, use_ssl=s.ldap_url.lower().startswith("ldaps"), tls=tls,
                  get_info=NONE, connect_timeout=s.ldap_timeout)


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
    server = _server()
    try:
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
                raise LdapError("Échec de connexion du compte de service LDAP")
            return None
        search_conn.search(
            s.ldap_base_dn,
            s.ldap_user_filter.format(username=escape_filter_chars(username)),
            SUBTREE,
            attributes=["sAMAccountName", "displayName", "mail", "userPrincipalName"],
        )
        if len(search_conn.entries) != 1:
            return None
        entry = search_conn.entries[0]
        user_dn = entry.entry_dn

        # 2) vérification du mot de passe de l'utilisateur
        if s.ldap_bind_dn:
            user_conn = Connection(server, user_dn, password, authentication=SIMPLE,
                                   receive_timeout=s.ldap_timeout)
            if not user_conn.bind():
                return None
            user_conn.unbind()

        # 3) groupes
        if s.ldap_allowed_group and not _in_group(search_conn, user_dn, s.ldap_allowed_group):
            log.info("Utilisateur %s hors du groupe autorisé", username)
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
    except LDAPException as exc:
        log.warning("Erreur LDAP: %s", exc)
        raise LdapError(str(exc)) from exc


def test_connection() -> tuple[bool, str]:
    s = get_settings()
    if not s.ldap_enabled:
        return False, "LDAP désactivé"
    try:
        if s.ldap_bind_dn:
            c = Connection(_server(), s.ldap_bind_dn, s.ldap_bind_password, receive_timeout=s.ldap_timeout)
            ok = c.bind()
            c.unbind()
            return ok, "Connexion OK" if ok else "Échec du bind du compte de service"
        c = Connection(_server(), receive_timeout=s.ldap_timeout)
        c.open()
        c.unbind()
        return True, "Serveur joignable"
    except LDAPException as exc:
        return False, str(exc)
