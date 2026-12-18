# Sur iPhone

## Installer l'application

Pas besoin de l'App Store : MealManager est une **application web installable** (PWA).

1. Ouvrez `https://repas.mondomaine.fr` dans **Safari** et connectez-vous.
2. Touchez **Partager** puis **Sur l'écran d'accueil**.

L’icône « MealManager » s'ouvre en plein écran, sans barre Safari, avec barre d'onglets en bas, mode sombre automatique et photos en cache. La session reste ouverte 30 jours (`SESSION_DAYS`).

## Importer une recette depuis Safari (raccourci « Partager »)

L'adresse `https://repas.mondomaine.fr/recettes/importer?url=<lien>` importe directement la recette. Pour l'avoir dans la feuille de partage :

1. App **Raccourcis** › **+** › nommez-le « Ajouter à MealManager ».
2. Réglages du raccourci (ⓘ) › activez **Afficher dans la feuille de partage**, types : *URL*.
3. Actions :
   - **Encoder en URL** : *Entrée du raccourci*
   - **Texte** : `https://repas.mondomaine.fr/recettes/importer?url=` suivi de la variable *Texte encodé*
   - **Ouvrir les URL** : *Texte*

Sur une page de recette dans Safari : **Partager › Ajouter à MealManager** → la recette est importée et s'affiche.

## Le menu dans le Calendrier de l'iPhone

1. Dans MealManager : **Réglages › Home Assistant & calendrier**, créez un jeton « iPhone ».
2. Copiez l'URL d'abonnement calendrier.
3. iPhone : **Réglages › Calendrier › Comptes › Ajouter un compte › Autre › S'abonner à un calendrier**, collez l'URL.

Les repas apparaissent dans le Calendrier (et sur la montre / les widgets Calendrier).

## Et une vraie app native ?

Une app App Store demanderait un compte développeur Apple (99 €/an) et une publication à chaque mise à jour. La PWA offre la même expérience au quotidien et se met à jour toute seule avec le conteneur : c'est le choix retenu.
