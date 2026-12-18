"""Diagnostic Active Directory, à lancer dans le conteneur :

    docker exec -it mealmanager python -m app.ldap_diag baptiste

Vérifie le compte de service, la recherche de l'utilisateur, ses groupes,
l'existence des groupes configurés, puis (optionnel) le mot de passe.
"""
import getpass
import sys

from ldap3 import BASE, SIMPLE, SUBTREE, Connection
from ldap3.core.exceptions import LDAPException
from ldap3.utils.conv import escape_filter_chars

from .config import get_settings
from .ldap_auth import _in_group, _make_server, ldap_urls


def ok(msg: str) -> None:
    print(f"  [OK]    {msg}")


def ko(msg: str) -> None:
    print(f"  [ECHEC] {msg}")


def main() -> int:
    s = get_settings()
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    username = sys.argv[1].split("\\")[-1].split("@")[0]
    print(f"\nLDAP_URL={s.ldap_url}\nLDAP_BASE_DN={s.ldap_base_dn}\nfiltre={s.ldap_user_filter}\n")
    url = ldap_urls()[0]
    print(f"Contrôleur testé : {url}")
    try:
        server = _make_server(url)
        if not s.ldap_bind_dn:
            ko("LDAP_BIND_DN vide : le diagnostic nécessite le compte de service")
            return 1
        conn = Connection(server, s.ldap_bind_dn, s.ldap_bind_password, authentication=SIMPLE,
                          receive_timeout=s.ldap_timeout)
        if not conn.bind():
            ko(f"compte de service refusé : {conn.result.get('description')} {conn.result.get('message')}")
            print("     -> vérifiez LDAP_BIND_DN (DN complet) et LDAP_BIND_PASSWORD")
            return 1
        ok(f"compte de service connecté ({s.ldap_bind_dn})")

        flt = s.ldap_user_filter.format(username=escape_filter_chars(username))
        conn.search(s.ldap_base_dn, flt, SUBTREE, attributes=["sAMAccountName", "displayName", "memberOf"])
        if len(conn.entries) != 1:
            ko(f"{len(conn.entries)} compte(s) trouvé(s) pour '{username}' sous {s.ldap_base_dn}")
            print("     -> vérifiez LDAP_BASE_DN (ex. DC=yosemite,DC=local) et le nom d'utilisateur")
            return 1
        entry = conn.entries[0]
        user_dn = entry.entry_dn
        ok(f"utilisateur trouvé : {user_dn}")
        groups = entry.memberOf.values if "memberOf" in entry else []
        print("     groupes directs :")
        for g in groups or ["(aucun)"]:
            print(f"       - {g}")

        for label, dn in (("LDAP_ALLOWED_GROUP", s.ldap_allowed_group), ("LDAP_ADMIN_GROUP", s.ldap_admin_group)):
            if not dn:
                print(f"  [--]    {label} vide (non utilisé)")
                continue
            conn.search(dn, "(objectClass=group)", BASE, attributes=["cn"])
            if not conn.entries:
                ko(f"{label} introuvable dans l'AD : {dn}")
                print("     -> copiez le DN exact : Utilisateurs et ordinateurs AD > groupe > Éditeur d'attributs"
                      " > distinguishedName")
                continue
            if _in_group(conn, user_dn, dn):
                ok(f"{username} est membre de {label}")
            else:
                ko(f"{username} n'est PAS membre de {label} ({dn})")

        pw = getpass.getpass(f"\nMot de passe de {username} (Entrée pour passer) : ")
        if pw:
            uc = Connection(server, user_dn, pw, authentication=SIMPLE, receive_timeout=s.ldap_timeout)
            if uc.bind():
                ok("mot de passe accepté par l'AD")
                uc.unbind()
            else:
                ko(f"mot de passe refusé : {uc.result.get('message')}")
                print("     (data 52e = mot de passe faux, 533 = compte désactivé, 701/532 = expiré, 775 = verrouillé)")
        conn.unbind()
    except LDAPException as exc:
        ko(f"erreur LDAP : {exc}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
