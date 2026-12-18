# Intégration Home Assistant

## 0. Activer l'intégration

Dans **Réglages › Home Assistant & calendrier**, un administrateur peut activer ou désactiver séparément **Home Assistant** et le **calendrier** (activés par défaut). Désactivée, l'intégration répond « 404 » même avec un jeton valide, et sa configuration n'est plus affichée.

## 1. Créer un jeton

Dans MealManager : **Réglages › Home Assistant & calendrier › Créer**. Copiez le jeton (affiché une seule fois). La page affiche aussi la configuration prête à copier, avec votre adresse.

## 2. Capteur « Repas du jour »

Dans `configuration.yaml` :

```yaml
rest:
  - resource: https://repas.mondomaine.fr/api/integrations/home-assistant
    headers:
      Authorization: Bearer mm_xxxxxxxxxxxxxxxx
    scan_interval: 900
    sensor:
      - name: "Repas du jour"
        unique_id: mealmanager_repas_du_jour
        icon: mdi:silverware-fork-knife
        value_template: "{{ value_json.state }}"
        json_attributes:
          - today
          - tomorrow
          - week
```

Redémarrez Home Assistant. L'état vaut le dîner du jour (ou le déjeuner). Les attributs contiennent :

```json
{
  "today":    { "date": "2026-12-18", "lunch": "Gratin dauphinois", "dinner": "Pizza maison",
                "lunch_image": "https://…/media/abc.webp", "lunch_url": "https://…/recettes/4" },
  "tomorrow": { … },
  "week":     [ { "date": "…", "slot": "dinner", "slot_label": "Dîner", "meal": "…" } ]
}
```

## 3. Carte pour le tableau de bord

```yaml
type: markdown
title: 🍽️ Au menu
content: >
  **Ce midi :** {{ state_attr('sensor.repas_du_jour', 'today').lunch | default('—') }}

  **Ce soir :** {{ state_attr('sensor.repas_du_jour', 'today').dinner | default('—') }}

  <small>Demain soir : {{ state_attr('sensor.repas_du_jour', 'tomorrow').dinner | default('—') }}</small>
```

Avec photo :

```yaml
type: picture-entity
entity: sensor.repas_du_jour
image: "{{ state_attr('sensor.repas_du_jour','today').dinner_image }}"
```
(ou une carte `markdown` avec `<img src="…">`).

## 4. Calendrier

Ajoutez l'intégration **Calendrier distant** (Remote Calendar) avec l'URL :

```
https://repas.mondomaine.fr/api/integrations/calendar.ics?token=mm_xxxxxxxxxxxxxxxx
```

Les repas apparaissent dans la carte Calendrier (midi à 12 h 30, soir à 19 h 30).

## 5. Ouvrir l'appli dans Home Assistant

```yaml
# configuration.yaml
panel_iframe:
  repas:
    title: Repas
    icon: mdi:silverware-fork-knife
    url: https://repas.mondomaine.fr
```

(Sur les versions récentes : **Paramètres › Tableaux de bord › Ajouter › Page web**.) L'application doit être servie en HTTPS si Home Assistant l'est.

## Exemple d'automatisation : notification à 17 h

```yaml
automation:
  - alias: Rappel du dîner
    trigger: { platform: time, at: "17:00:00" }
    condition: "{{ state_attr('sensor.repas_du_jour','today').dinner is defined }}"
    action:
      - service: notify.mobile_app_iphone
        data:
          title: "Ce soir 🍽️"
          message: "{{ state_attr('sensor.repas_du_jour','today').dinner }}"
```
