import random
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import app_settings
from ..db import get_db
from ..models import MealPlanEntry, Recipe, ShoppingItem, User
from ..schemas import SLOTS, AutofillIn, GenerateShoppingIn, PlanEntryIn, PlanEntryOut, PlanEntryPatch, ShoppingOut
from ..security import current_user
from .shopping import remembered_store, snapshot

router = APIRouter(prefix="/api/plan", tags=["planning"])


def chosen_options(e: MealPlanEntry) -> list[dict]:
    """Option retenue pour chaque choix de la recette (la première si rien n'est choisi)."""
    if not e.recipe:
        return []
    picked = e.choices or []
    out = []
    for i, g in enumerate(e.recipe.choices or []):
        opts = g.get("options") or []
        if opts:
            j = picked[i] if i < len(picked) and isinstance(picked[i], int) and 0 <= picked[i] < len(opts) else 0
            out.append(opts[j])
    return out


def meal_label(e: MealPlanEntry) -> str:
    """« Cordons bleus (frites) »"""
    if not e.recipe:
        return e.title
    names = [o.get("name", "") for o in chosen_options(e) if o.get("name")]
    return f"{e.recipe.name} ({', '.join(n.lower() for n in names)})" if names else e.recipe.name


def entries_between(db: Session, start: date, end: date) -> list[MealPlanEntry]:
    order = {s: i for i, s in enumerate(SLOTS)}
    rows = db.scalars(select(MealPlanEntry).where(MealPlanEntry.day >= start, MealPlanEntry.day <= end)).unique().all()
    return sorted(rows, key=lambda e: (e.day, order.get(e.slot, 9), e.position, e.id))


@router.get("", response_model=list[PlanEntryOut])
def get_plan(start: date, end: date, db: Session = Depends(get_db), _: User = Depends(current_user)):
    if (end - start).days > 62:
        raise HTTPException(400, "Période trop longue")
    return entries_between(db, start, end)


def _check(slot: str | None, recipe_id: int | None, db: Session):
    if slot is not None and slot not in SLOTS:
        raise HTTPException(400, "Créneau inconnu")
    if recipe_id is not None and not db.get(Recipe, recipe_id):
        raise HTTPException(404, "Recette introuvable")


@router.post("", response_model=PlanEntryOut, status_code=201)
def add_entry(body: PlanEntryIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    _check(body.slot, body.recipe_id, db)
    if not body.recipe_id and not body.title.strip():
        raise HTTPException(400, "Choisissez une recette ou saisissez un intitulé")
    e = MealPlanEntry(**body.model_dump())
    db.add(e)
    db.commit()
    db.refresh(e)
    return e


@router.patch("/{eid}", response_model=PlanEntryOut)
def patch_entry(eid: int, body: PlanEntryPatch, db: Session = Depends(get_db), _: User = Depends(current_user)):
    e = db.get(MealPlanEntry, eid)
    if not e:
        raise HTTPException(404, "Repas introuvable")
    data = body.model_dump(exclude_unset=True)
    _check(data.get("slot"), data.get("recipe_id"), db)
    if "recipe_id" in data and data["recipe_id"] != e.recipe_id and "choices" not in data:
        data["choices"] = []  # autre recette : ses propres choix
    if data.get("choices", []) is None:
        data["choices"] = []
    for k, v in data.items():
        setattr(e, k, v)
    db.commit()
    db.refresh(e)
    return e


@router.delete("/{eid}", status_code=204)
def delete_entry(eid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    e = db.get(MealPlanEntry, eid)
    if e:
        db.delete(e)
        db.commit()


@router.post("/autofill", response_model=list[PlanEntryOut])
def autofill(body: AutofillIn, favorites_only: bool = False,
             db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Remplit les créneaux vides de la période avec des recettes au hasard,
    selon les difficultés choisies (et des plats faciles en semaine si demandé)."""
    slots = [s for s in app_settings.get_all(db)["slots"] if s in ("lunch", "dinner")] or ["dinner"]
    q = select(Recipe)
    if body.favorites_only or favorites_only:
        q = q.where(Recipe.favorite.is_(True))
    pool = list(db.scalars(q).all())
    allowed = set(body.difficulties) if body.difficulties else None

    def ok(r: Recipe, d: date) -> bool:
        if body.easy_weekdays and d.weekday() < 5:
            return r.difficulty == 1
        return allowed is None or r.difficulty in allowed

    days = [body.start + timedelta(days=i) for i in range((body.end - body.start).days + 1)]
    if not any(ok(r, d) for r in pool for d in days):
        raise HTTPException(400, "Aucune recette ne correspond : renseignez la difficulté de vos recettes")
    taken = {(e.day, e.slot) for e in entries_between(db, body.start, body.end)}
    recent = {e.recipe_id for e in entries_between(db, body.start - timedelta(days=14), body.end)}
    random.shuffle(pool)
    # d'abord des recettes pas servies récemment ni déjà tirées, sinon on accepte une répétition
    pool.sort(key=lambda r: r.id in recent)
    used: set[int] = set()
    d = body.start
    while d <= body.end:
        for s in slots:
            if (d, s) in taken:
                continue
            fits = [r for r in pool if ok(r, d)]
            if not fits:
                continue
            r = next((x for x in fits if x.id not in used), None) or random.choice(fits)
            used.add(r.id)
            picks = [random.randrange(len(g.get("options") or [None])) for g in (r.choices or [])]
            db.add(MealPlanEntry(day=d, slot=s, recipe_id=r.id, choices=picks))
        d += timedelta(days=1)
    db.commit()
    return entries_between(db, body.start, body.end)


@router.post("/shopping", response_model=list[ShoppingOut])
def generate_shopping(body: GenerateShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Ajoute à la liste de courses les ingrédients des recettes de la période (sans rien effacer)."""
    snapshot(db, "Avant « Faire la liste »")
    existing = {(i.text.lower(), i.source) for i in db.scalars(select(ShoppingItem))}
    pos = len(existing)
    for e in entries_between(db, body.start, body.end):
        if not e.recipe:
            continue
        lines = list(e.recipe.ingredients) + [x for o in chosen_options(e) for x in o.get("ingredients", [])]
        for ing in lines:
            key = (ing.lower(), e.recipe.name)
            if key in existing:
                continue
            existing.add(key)
            pos += 1
            db.add(ShoppingItem(text=ing, source=e.recipe.name, position=pos,
                                store_id=remembered_store(db, ing)))
    db.commit()
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.checked, ShoppingItem.position)).all()
