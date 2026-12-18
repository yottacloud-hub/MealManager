# Sur iPhone

## Installer l'application

Pas besoin de l'App Store : MealManager est une **application web installable** (PWA).

1. Ouvrez `https://repas.mondomaine.fr` dans **Safari** et connectez-vous.
2. Touchez **Partager** puis **Sur l'écran d'accueil**.

L’icône « MealManager » s'ouvre en plein écran, sans barre Safari, avec barre d'onglets en bas, mode sombre automatique et photos en cache. La session reste ouverte 30 jours (`SESSION_DAYS`).

## Hors ligne (supermarché, cave…)

L'appli garde sur le téléphone une copie du menu de la semaine (et de la suivante), de toutes les recettes et de la liste de courses. Sans réseau :

- tout reste consultable, y compris le pas-à-pas des recettes ;
- cocher, ajouter ou retirer un article, changer le magasin d'un article, modifier le menu : c'est enregistré tout de suite et un badge **Hors ligne · 3** indique les modifications en attente ;
- au retour du réseau (ou à la prochaine ouverture de l'appli), tout est envoyé au serveur, dans l'ordre.

Ce qui demande le réseau : importer ou modifier une recette, générer la liste depuis le menu, « Compléter au hasard ». Si deux personnes modifient le même article hors ligne, la dernière synchronisée l'emporte.

iOS ne synchronise pas en arrière-plan : l'envoi se fait quand l'appli est ouverte.

## L'icône n'apparaît pas sur l'écran d'accueil ?

iOS télécharge l'icône au moment de l'ajout et ne la met jamais à jour ensuite.

1. Vérifiez que le **certificat HTTPS est valide** pour le nom utilisé (pas d'avertissement « Non sécurisé » dans Safari) : avec un certificat refusé, iOS ne récupère pas l'icône et affiche une capture ou une lettre.
2. Supprimez l'icône de l'écran d'accueil, ouvrez l'appli dans Safari, rechargez la page, puis refaites **Partager › Sur l'écran d'accueil**.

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
