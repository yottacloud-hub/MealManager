"""Historique des recettes : une version est enregistrée avant chaque modification ou suppression.

Les photos référencées par une version sont conservées tant que la version existe, pour qu'une
restauration retrouve aussi l'image.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import event, func, select, update
from sqlalchemy.orm import Session

from . import importer
from .config import get_settings
from .models import MealPlanEntry, Recipe, RecipeVersion, User

# champs restaurés (le favori et la note sont des réglages personnels, pas du contenu)
CONTENT = ("name", "description", "image", "source_url", "servings", "prep_time", "cook_time", "total_time",
           "ingredients", "choices", "instructions", "tags", "notes", "difficulty")
KEEP_PER_RECIPE = 25
KEEP_DELETED = timedelta(days=180)

LABELS = {
    "name": "Nom", "description": "Description", "image": "Photo", "source_url": "Lien",
    "servings": "Portions", "prep_time": "Temps", "cook_time": "Temps", "total_time": "Temps",
    "ingredients": "Ingrédients", "choices": "Ingrédients au choix", "instructions": "Étapes",
    "tags": "Catégories", "notes": "Notes", "difficulty": "Difficulté",
}


def aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def state(r: Recipe) -> dict:
    return {k: getattr(r, k) for k in (*CONTENT, "favorite", "rating")}


def _content(d: dict | None) -> dict:
    return {k: (d or {}).get(k) for k in CONTENT}


def changes(before: dict, after: dict | None) -> list[str]:
    """Ce qui a changé entre une version et l'état suivant (libellés, sans doublon)."""
    if after is None:
        return ["Supprimée"]
    out: list[str] = []
    for k in CONTENT:
        if before.get(k) != after.get(k) and LABELS[k] not in out:
            out.append(LABELS[k])
    return out


def _who(user: User | None) -> str:
    return (user.display_name or user.username) if user else ""


def save(db: Session, r: Recipe, reason: str, user: User | None) -> None:
    """Mémorise l'état actuel de la recette, sauf s'il est identique à la dernière version."""
    data = state(r)
    last = db.scalars(select(RecipeVersion).where(RecipeVersion.recipe_id == r.id)
                      .order_by(RecipeVersion.id.desc()).limit(1)).first()
    if last and _content(last.data) == _content(data) and reason != "Avant suppression":
        return
    if reason == "Avant suppression":
        # pour remettre la recette dans le planning si on la restaure
        data["_plan"] = list(db.scalars(select(MealPlanEntry.id).where(MealPlanEntry.recipe_id == r.id)))
    db.add(RecipeVersion(recipe_id=r.id, name=r.name, reason=reason, user=_who(user), data=data))
    db.flush()
    _prune(db, r.id)


def _prune(db: Session, recipe_id: int) -> None:
    old = list(db.scalars(select(RecipeVersion).where(RecipeVersion.recipe_id == recipe_id)
                          .order_by(RecipeVersion.id.desc()).offset(KEEP_PER_RECIPE)))
    # versions des recettes supprimées depuis longtemps
    limit = datetime.now(timezone.utc) - KEEP_DELETED
    existing = select(Recipe.id)
    old += [v for v in db.scalars(select(RecipeVersion).where(RecipeVersion.recipe_id.not_in(existing)))
            if aware(v.created_at) < limit]
    images = {v.data.get("image") for v in old}
    for v in old:
        db.delete(v)
    db.flush()
    for name in images:
        release_image(db, name)


def release_image(db: Session, name: str | None) -> None:
    """Supprime le fichier d'une photo qui n'est plus utilisée par aucune recette ni version."""
    if not name:
        return
    if db.scalar(select(func.count()).select_from(Recipe).where(Recipe.image == name)):
        return
    if db.scalar(select(func.count()).select_from(RecipeVersion)
                 .where(func.json_extract(RecipeVersion.data, "$.image") == name)):
        return
    importer.delete_image(name)


def restore(db: Session, v: RecipeVersion, user: User) -> Recipe:
    """Remet la recette dans l'état de la version (recrée la recette si elle a été supprimée)."""
    data = v.data
    image = data.get("image") or ""
    if image and not (get_settings().images_dir / image).is_file():
        image = ""
    r = db.get(Recipe, v.recipe_id)
    if r:
        save(db, r, "Avant restauration", user)
        previous = r.image
        for k in CONTENT:
            setattr(r, k, data.get(k))
        r.image = image
        db.flush()
        if previous != image:
            release_image(db, previous)
        return r
    r = Recipe(id=v.recipe_id, **{k: data.get(k) for k in CONTENT}, favorite=bool(data.get("favorite")),
               rating=data.get("rating") or 0, created_by=user.id)
    r.image = image
    db.add(r)
    db.flush()
    plan = data.get("_plan") or []
    if plan:
        db.execute(update(MealPlanEntry).where(MealPlanEntry.id.in_(plan), MealPlanEntry.recipe_id.is_(None))
                   .values(recipe_id=r.id))
    return r


@event.listens_for(Recipe, "before_insert")
def _fresh_id(_mapper, connection, target: Recipe) -> None:
    """Jamais le numéro d'une recette supprimée : sa restauration doit retrouver le sien."""
    if target.id is None:
        top = connection.execute(select(func.max(Recipe.id))).scalar() or 0
        old = connection.execute(select(func.max(RecipeVersion.recipe_id))).scalar() or 0
        target.id = max(top, old) + 1
