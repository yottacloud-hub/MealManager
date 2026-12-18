import random
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import app_settings
from ..db import get_db
from ..models import MealPlanEntry, Recipe, ShoppingItem, User
from ..schemas import SLOTS, GenerateShoppingIn, PlanEntryIn, PlanEntryOut, PlanEntryPatch, ShoppingOut
from ..security import current_user
from .shopping import remembered_store

router = APIRouter(prefix="/api/plan", tags=["planning"])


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
def autofill(body: GenerateShoppingIn, favorites_only: bool = False,
             db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Remplit les créneaux vides de la période avec des recettes au hasard."""
    slots = [s for s in app_settings.get_all(db)["slots"] if s in ("lunch", "dinner")] or ["dinner"]
    q = select(Recipe.id)
    if favorites_only:
        q = q.where(Recipe.favorite.is_(True))
    pool = list(db.scalars(q).all())
    if not pool:
        raise HTTPException(400, "Aucune recette disponible pour remplir la semaine")
    taken = {(e.day, e.slot) for e in entries_between(db, body.start, body.end)}
    recent = {e.recipe_id for e in entries_between(db, body.start - timedelta(days=14), body.end)}
    candidates = [r for r in pool if r not in recent] or pool
    random.shuffle(candidates)
    i = 0
    d = body.start
    while d <= body.end:
        for s in slots:
            if (d, s) not in taken:
                db.add(MealPlanEntry(day=d, slot=s, recipe_id=candidates[i % len(candidates)]))
                i += 1
        d += timedelta(days=1)
    db.commit()
    return entries_between(db, body.start, body.end)


@router.post("/shopping", response_model=list[ShoppingOut])
def generate_shopping(body: GenerateShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Ajoute à la liste de courses les ingrédients des recettes de la période."""
    existing = {(i.text.lower(), i.source) for i in db.scalars(select(ShoppingItem))}
    pos = len(existing)
    for e in entries_between(db, body.start, body.end):
        if not e.recipe:
            continue
        for ing in e.recipe.ingredients:
            key = (ing.lower(), e.recipe.name)
            if key in existing:
                continue
            existing.add(key)
            pos += 1
            db.add(ShoppingItem(text=ing, source=e.recipe.name, position=pos,
                                store_id=remembered_store(db, ing)))
    db.commit()
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.checked, ShoppingItem.position)).all()
