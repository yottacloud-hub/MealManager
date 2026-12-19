# 🍲 MealManager — les repas de la famille

Une application simple et jolie pour planifier les repas de la semaine, ranger les recettes de la famille et faire la liste de courses. Inspirée de [Mealie](https://mealie.io), en plus léger et plus épuré.

- **Semaine** : midi et soir (+ petit-déj et goûter en option), glisser-déposer, « compléter au hasard ».
- **Recettes** : import en collant un lien (Marmiton, 750g, Cuisine AZ, Jow, Ricardo… plus de 500 sites), photos, favoris, notes, mode cuisine (l'écran reste allumé).
- **Courses** : générées depuis le menu, triées par **magasin** (l'appli retient le magasin de chaque ingrédient) ou par recette, synchronisées entre téléphones.
- **Hors ligne** : menu, recettes et courses restent consultables sans réseau ; les modifications sont mises en file d'attente et synchronisées au retour de la connexion.
- **Active Directory** : connexion avec les comptes du domaine, restreinte à un groupe, et un groupe admin.
- **Double authentification** : code à 6 chiffres (Google Authenticator, Microsoft Authenticator, app Mots de passe de l'iPhone…), avec codes de secours ; facultative ou obligatoire pour tous.
- **iPhone** : s'installe sur l'écran d'accueil comme une vraie app (PWA), mode sombre automatique.
- **Home Assistant** : capteur « Repas du jour » + calendrier ICS (aussi utilisable dans le Calendrier de l'iPhone), activables séparément dans les réglages.
- **Un seul conteneur**, un seul volume `/data` (SQLite + photos).

## Installation

```bash
mkdir mealmanager && cd mealmanager
curl -O https://raw.githubusercontent.com/yottacloud-hub/mealmanager/main/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/yottacloud-hub/mealmanager/main/.env.example
nano .env          # renseigner l'AD et le compte admin de secours
docker compose up -d
```

L'application écoute sur le port **8000**. Publiez-la ensuite via le Sophos XG : voir [docs/sophos-xg.md](docs/sophos-xg.md).

> Le dépôt étant privé, il faut d'abord un `docker login ghcr.io` (jeton GitHub avec le droit `read:packages`), ou rendre le package public dans GitHub › Packages.

### Active Directory

1. Créez un compte de service en lecture seule (ex. `svc-mealmanager`).
2. Créez les groupes `MealManager-Users` (toute la famille) et `MealManager-Admins`.
3. Renseignez les variables `LDAP_*` du `.env` (le fichier d'exemple est commenté).
4. Dans **Réglages › Administration**, le bouton **Tester** vérifie la connexion.

**Redondance** : indiquez plusieurs contrôleurs sur une seule ligne, séparés par des virgules (`LDAP_URL=ldaps://dc01…:636,ldaps://dc02…:636`). Si l'un ne répond pas, l'appli passe au suivant et le met de côté 5 minutes (il reste essayé en dernier recours). Le bouton **Tester** affiche l'état de chaque contrôleur.

Les identifiants acceptés : `prenom.nom`, `DOMAINE\prenom.nom` ou `prenom.nom@domaine.local`. Les groupes imbriqués sont pris en charge. Le compte local `ADMIN_USERNAME` reste disponible en secours si le contrôleur de domaine est injoignable ; videz ces variables pour le désactiver.

Pour LDAPS avec une autorité de certification interne, montez le certificat dans le conteneur (`- ./ca.crt:/ca.crt:ro`) et indiquez `LDAP_CA_FILE=/ca.crt`.

### Double authentification (code à 6 chiffres)

Chacun l'active dans **Réglages › Sécurité** : on scanne le QR code avec une application d'authentification (Google Authenticator, Microsoft Authenticator, 1Password, l'app **Mots de passe** de l'iPhone…), on saisit un premier code, et l'appli affiche **10 codes de secours** à usage unique à garder en lieu sûr.

- Pour l'imposer à tout le monde : `MFA_REQUIRED=true` dans `.env`. Chaque membre devra l'activer à sa prochaine connexion (les sessions déjà ouvertes restent valides jusqu'à leur expiration).
- Compte local `ADMIN_USERNAME` : avec `ADMIN_LOCAL_ONLY=true`, il n'est accepté que depuis le réseau local (10.x, 172.16-31.x, 192.168.x, réglable via `ADMIN_ALLOWED_NETWORKS`), et sans double authentification. Une session ouverte en local est refusée si elle est réutilisée depuis l'extérieur. Renseignez `FORWARDED_ALLOW_IPS` avec l'IP du Sophos telle que le conteneur la voit : seule cette adresse est crue quand elle transmet l'IP du visiteur. Avec `*` (valeur par défaut), l'IP transmise serait falsifiable, et le compte est donc refusé dès que la requête passe par le proxy.
- Téléphone perdu et plus de codes de secours : un administrateur la réinitialise dans **Réglages › Administration › Membres** (icône bouclier) ; le membre la réactive ensuite.
- Le téléphone doit être à l'heure (réglage automatique) : un décalage de plus de 30 secondes fait refuser les codes.

## Mises à jour

Chaque modification poussée sur `main` produit automatiquement une nouvelle image (`ghcr.io/yottacloud-hub/mealmanager:latest`, amd64 + arm64) via GitHub Actions.

```bash
docker compose pull && docker compose up -d
```

C'est tout : la base de données se met à jour toute seule au démarrage. Pour ne plus y penser, décommentez le service **Watchtower** dans `docker-compose.yml` (mise à jour chaque nuit à 4 h). Le numéro de version installé est affiché dans **Réglages › Application** ; chaque image est aussi publiée sous ce numéro. Pour figer une version, remplacez `latest` par ce numéro (ex. `ghcr.io/yottacloud-hub/mealmanager:1.24`).

## Sauvegarde

Tout est dans `./data`. Depuis l'appli : **Réglages › Administration › Télécharger une sauvegarde** (ZIP cohérent base + photos). Pour restaurer : arrêter le conteneur, dézipper dans `./data`, redémarrer.

## Guides

- [Publication derrière le Sophos XG](docs/sophos-xg.md)
- [Home Assistant](docs/home-assistant.md)
- [iPhone : installation, raccourci « Partager », calendrier](docs/iphone.md)

## Développement

```bash
# API (port 8077)
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
DATA_DIR=../data ADMIN_USERNAME=admin ADMIN_PASSWORD=admin uvicorn app.main:app --reload --port 8077
# Interface (port 5173, proxy vers l'API)
cd frontend && npm install && npm run dev
```

Pile technique : FastAPI, SQLAlchemy/SQLite, ldap3, recipe-scrapers · React, Tailwind CSS, TanStack Query, PWA. Documentation de l'API : `/api/docs`.
