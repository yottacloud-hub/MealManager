# Publier MealManager derrière le Sophos XG (Firewall)

MealManager se publie comme n'importe quel site HTTP via la **protection des serveurs web** (WAF). Le Sophos gère le certificat HTTPS ; le conteneur reste en HTTP sur le réseau interne.

## 1. Serveur web

**Protection des serveurs web › Serveurs web › Ajouter**

| Champ | Valeur |
| --- | --- |
| Nom | MealManager |
| Hôte | IP de la machine Docker |
| Type | HTTP (non chiffré) |
| Port | 8000 |
| Keep-alive | activé |
| Délai d'attente | 300 |

## 2. Règle de pare-feu (application web)

**Règles et stratégies › Ajouter une règle › Nouvelle règle › Serveur web**

- **Hébergé sur** : HTTPS, port 443, interface WAN, domaine `repas.mondomaine.fr`
- **Certificat** : votre certificat (Let's Encrypt intégré ou importé) ; cochez **Rediriger HTTP vers HTTPS**
- **Serveurs protégés** › chemin `/` › serveur **MealManager**
- **Avancé** :
  - ✅ **Transmettre l'en-tête Host** (Pass host header)
  - ❌ Laissez **désactivés** : « Réécrire les URL HTML », « Réécrire les cookies », « Désactiver la compression » n'est pas nécessaire
  - Stratégie de protection : si vous activez une stratégie WAF, désactivez le **renforcement des URL statiques/formulaires** (« Static URL hardening » / « Form hardening ») qui casse les applications JavaScript. Les règles OWASP de base fonctionnent.

Le Sophos envoie `X-Forwarded-For` et `X-Forwarded-Proto` : MealManager les utilise pour poser des cookies `Secure` et connaître l'IP réelle du client (anti-force brute).

## 3. Vérification

- `https://repas.mondomaine.fr/api/health` → `{"status":"ok",…}`
- Connexion avec un compte AD membre de `MealManager-Users`.

## Accès uniquement depuis la maison ?

Ajoutez dans la règle une **source** limitée à vos réseaux, ou laissez ouvert : l'application est protégée par l'authentification AD et limite les tentatives de connexion. Pour Home Assistant et le calendrier, les jetons d'API ne donnent accès qu'en lecture aux menus. Si l'appli est publiée sur Internet, activez la **double authentification** (`MFA_REQUIRED=true`, voir le README).
