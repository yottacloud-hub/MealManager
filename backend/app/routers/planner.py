import random
import unicodedata
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import app_settings
from ..db import get_db
from ..models import MealPlanEntry, PlanSnapshot, Recipe, ShoppingItem, User
from ..schemas import (SLOTS, AutofillIn, GenerateShoppingIn, PlanEntryIn, PlanEntryOut, PlanEntryPatch,
                       PlanSnapshotOut, ShoppingOut)
from ..security import current_user
from ..ingredients import group_key, merged_text
from .shopping import ensure_unlocked, remembered_store, snapshot

router = APIRouter(prefix="/api/plan", tags=["planning"])

# --- Historique du planning ----------------------------------------------------

KEEP_PLAN_SNAPSHOTS = 80
AUTO_EVERY = timedelta(minutes=30)
DAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
SLOT_LABELS = {"breakfast": "matin", "lunch": "midi", "snack": "goûter", "dinner": "soir"}


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def week_of(db: Session, d: date) -> tuple[date, date]:
    """Semaine (selon le premier jour choisi dans les réglages) qui contient ce jour."""
    first = app_settings.get_all(db).get("week_start", 0)
    start = d - timedelta(days=(d.weekday() - first) % 7)
    return start, start + timedelta(days=6)


def _plan_state(db: Session, start: date, end: date) -> list[dict]:
    rows = db.scalars(select(MealPlanEntry).where(MealPlanEntry.day >= start, MealPlanEntry.day <= end)
                      .order_by(MealPlanEntry.day, MealPlanEntry.slot, MealPlanEntry.position, MealPlanEntry.id))
    return [{"id": e.id, "day": e.day.isoformat(), "slot": e.slot, "recipe_id": e.recipe_id,
             "recipe_name": e.recipe.name if e.recipe else "", "title": e.title, "note": e.note,
             "position": e.position, "choices": list(e.choices or []), "leftover_of": e.leftover_of} for e in rows]


def plan_snapshot(db: Session, start: date, end: date, reason: str, user: User | None, auto: bool = False) -> None:
    """Mémorise le planning de la période avant de le modifier.

    auto=True : sauvegarde de fond (ajout, déplacement, retrait d'un repas), au plus une toutes les
    30 minutes par semaine, et jamais d'une semaine vide.
    """
    entries = _plan_state(db, start, end)
    if auto and not entries:
        return
    last = db.scalars(select(PlanSnapshot).where(PlanSnapshot.start == start, PlanSnapshot.end == end)
                      .order_by(PlanSnapshot.id.desc()).limit(1)).first()
    if last:
        if last.entries == entries:
            return
        if auto and datetime.now(timezone.utc) - _aware(last.created_at) < AUTO_EVERY:
            return
    who = (user.display_name or user.username) if user else ""
    db.add(PlanSnapshot(start=start, end=end, reason=reason, user=who, entries=entries))
    db.flush()
    old = db.scalars(select(PlanSnapshot.id).order_by(PlanSnapshot.id.desc()).offset(KEEP_PLAN_SNAPSHOTS)).all()
    if old:
        db.execute(delete(PlanSnapshot).where(PlanSnapshot.id.in_(old)))


def _auto(db: Session, user: User, *days: date) -> None:
    for wk in {week_of(db, d) for d in days if d}:
        plan_snapshot(db, *wk, "Sauvegarde automatique", user, auto=True)


@router.get("/history", response_model=list[PlanSnapshotOut])
def plan_history(start: date, end: date, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Sauvegardes qui concernent la période affichée."""
    rows = db.scalars(select(PlanSnapshot).where(PlanSnapshot.start <= end, PlanSnapshot.end >= start)
                      .order_by(PlanSnapshot.id.desc()))
    out = []
    for s in rows:
        meals = []
        for e in s.entries:
            d = date.fromisoformat(e["day"])
            name = e.get("recipe_name") or e.get("title") or "?"
            meals.append(f"{DAYS[d.weekday()]} {SLOT_LABELS.get(e['slot'], e['slot'])} : {name}")
        out.append(PlanSnapshotOut(id=s.id, created_at=_aware(s.created_at), start=s.start, end=s.end,
                                   reason=s.reason, user=s.user, count=len(s.entries), meals=meals))
    return out


@router.post("/history/{sid}/restore", response_model=list[PlanEntryOut])
def plan_restore(sid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Remet la période dans l'état sauvegardé (l'état actuel est sauvegardé avant : on peut revenir)."""
    s = db.get(PlanSnapshot, sid)
    if not s:
        raise HTTPException(404, "Sauvegarde introuvable")
    entries = list(s.entries)
    plan_snapshot(db, s.start, s.end, "Avant restauration", user)
    db.execute(delete(MealPlanEntry).where(MealPlanEntry.day >= s.start, MealPlanEntry.day <= s.end))
    recipes = set(db.scalars(select(Recipe.id)))
    new_ids: dict[int, MealPlanEntry] = {}
    links: list[tuple[MealPlanEntry, int]] = []
    for e in entries:
        rid = e.get("recipe_id") if e.get("recipe_id") in recipes else None
        row = MealPlanEntry(
            day=date.fromisoformat(e["day"]), slot=e["slot"], recipe_id=rid,
            # recette supprimée depuis : le repas reste affiché par son nom
            title=e.get("title") or ("" if rid else e.get("recipe_name", "")), note=e.get("note", ""),
            position=e.get("position", 0), choices=e.get("choices", []) if rid else [],
        )
        db.add(row)
        if e.get("id"):
            new_ids[e["id"]] = row
        if e.get("leftover_of"):
            links.append((row, e["leftover_of"]))
    db.flush()
    for row, old in links:  # restes : rattachés au repas d'origine recréé
        if old in new_ids:
            row.leftover_of = new_ids[old].id
    db.commit()
    return entries_between(db, s.start, s.end)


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
    label = f"{e.recipe.name} ({', '.join(n.lower() for n in names)})" if names else e.recipe.name
    return f"{label} — restes" if e.leftover_of else label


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


def next_meal(db: Session, day: date, slot: str) -> tuple[date, str]:
    """Repas suivant parmi ceux affichés : midi -> soir, soir -> lendemain midi."""
    shown = [s for s in SLOTS if s in app_settings.get_all(db)["slots"]] or ["lunch", "dinner"]
    after = [s for s in shown if SLOTS.index(s) > SLOTS.index(slot)] if slot in SLOTS else []
    return (day, after[0]) if after else (day + timedelta(days=1), shown[0])


def _set_leftovers(db: Session, e: MealPlanEntry, on: bool) -> None:
    current = list(db.scalars(select(MealPlanEntry).where(MealPlanEntry.leftover_of == e.id)))
    if on and not current and not e.leftover_of:
        d, s = next_meal(db, e.day, e.slot)
        db.add(MealPlanEntry(day=d, slot=s, recipe_id=e.recipe_id, title=e.title, choices=list(e.choices or []),
                             leftover_of=e.id))
    elif not on:
        for x in current:
            db.delete(x)


@router.post("", response_model=PlanEntryOut, status_code=201)
def add_entry(body: PlanEntryIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    _check(body.slot, body.recipe_id, db)
    if not body.recipe_id and not body.title.strip():
        raise HTTPException(400, "Choisissez une recette ou saisissez un intitulé")
    _auto(db, user, body.day)
    e = MealPlanEntry(**body.model_dump(exclude={"leftovers"}))
    db.add(e)
    db.flush()
    if body.leftovers:
        _set_leftovers(db, e, True)
    db.commit()
    db.refresh(e)
    return e


@router.patch("/{eid}", response_model=PlanEntryOut)
def patch_entry(eid: int, body: PlanEntryPatch, db: Session = Depends(get_db), user: User = Depends(current_user)):
    e = db.get(MealPlanEntry, eid)
    if not e:
        raise HTTPException(404, "Repas introuvable")
    data = body.model_dump(exclude_unset=True)
    _check(data.get("slot"), data.get("recipe_id"), db)
    _auto(db, user, e.day, data.get("day"))
    if "recipe_id" in data and data["recipe_id"] != e.recipe_id and "choices" not in data:
        data["choices"] = []  # autre recette : ses propres choix
    if data.get("choices", []) is None:
        data["choices"] = []
    leftovers = data.pop("leftovers", None)
    if e.leftover_of and "recipe_id" in data and data["recipe_id"] != e.recipe_id:
        e.leftover_of = None  # restes remplacés par un autre plat : un vrai repas
    for k, v in data.items():
        setattr(e, k, v)
    # les restes suivent le plat d'origine
    shared = {k: data[k] for k in ("recipe_id", "title", "choices") if k in data}
    if shared:
        for x in db.scalars(select(MealPlanEntry).where(MealPlanEntry.leftover_of == e.id)):
            for k, v in shared.items():
                setattr(x, k, v)
    if leftovers is not None:
        _set_leftovers(db, e, leftovers)
    db.commit()
    db.refresh(e)
    return e


@router.delete("/{eid}", status_code=204)
def delete_entry(eid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    e = db.get(MealPlanEntry, eid)
    if e:
        _auto(db, user, e.day)
        db.delete(e)
        db.commit()


LOOKBACK_DAYS = 56


def _norm(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def _pick(fits: list[Recipe], day: date, served: dict[int, list[date]], used: set[int], cutoff: date) -> Recipe:
    """Tirage d'une recette pour ce jour.

    1. Recettes pas encore tirées et non servies depuis `cutoff` (les semaines précédentes entières,
       la période remplie et les repas déjà prévus après), au hasard, en favorisant celles qu'on
       n'a pas mangées depuis longtemps.
    2. Sinon, celle dont le repas le plus proche est le plus éloigné (répétition la moins gênante).
    """
    def gap(r: Recipe) -> int:  # jours depuis (ou jusqu'à) le repas le plus proche ; 999 = jamais
        days = served.get(r.id)
        return min(abs((day - x).days) for x in days) if days else 999

    fresh = [r for r in fits if r.id not in used and all(x < cutoff for x in served.get(r.id, []))]
    if fresh:
        return random.choices(fresh, weights=[min(gap(r), LOOKBACK_DAYS) + 7 for r in fresh])[0]
    best = max(gap(r) for r in fits)
    return random.choice([r for r in fits if gap(r) == best])


@router.post("/autofill", response_model=list[PlanEntryOut])
def autofill(body: AutofillIn, favorites_only: bool = False,
             db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Remplit les créneaux vides de la période avec des recettes au hasard, selon les difficultés
    et types de plat choisis, en évitant les recettes servies les semaines précédentes."""
    slots = [s for s in app_settings.get_all(db)["slots"] if s in ("lunch", "dinner")] or ["dinner"]
    q = select(Recipe)
    if body.favorites_only or favorites_only:
        q = q.where(Recipe.favorite.is_(True))
    pool = list(db.scalars(q).all())
    if body.tags:
        wanted = {_norm(t) for t in body.tags if t.strip()}
        pool = [r for r in pool if wanted & {_norm(t) for t in r.tags or []}]
        if not pool:
            raise HTTPException(400, "Aucune recette de ce type : vérifiez les catégories de vos recettes")
    allowed = set(body.difficulties) if body.difficulties else None

    def ok(r: Recipe, d: date) -> bool:
        if body.easy_weekdays and d.weekday() < 5:
            return r.difficulty == 1
        return allowed is None or r.difficulty in allowed

    days = [body.start + timedelta(days=i) for i in range((body.end - body.start).days + 1)]
    if not any(ok(r, d) for r in pool for d in days):
        raise HTTPException(400, "Aucune recette ne correspond : renseignez la difficulté de vos recettes")
    plan_snapshot(db, body.start, body.end, "Avant « Compléter au hasard »", user)
    taken = {(e.day, e.slot) for e in entries_between(db, body.start, body.end)}
    # dernière fois que chaque recette a été servie (8 semaines avant, et repas déjà prévus)
    served: dict[int, list[date]] = {}
    for e in entries_between(db, body.start - timedelta(days=LOOKBACK_DAYS), body.end + timedelta(days=7)):
        if e.recipe_id:
            served.setdefault(e.recipe_id, []).append(e.day)
    used: set[int] = set()
    cutoff = body.start - timedelta(days=7 * body.avoid_weeks)
    d = body.start
    while d <= body.end:
        for s in slots:
            if (d, s) in taken:
                continue
            fits = [r for r in pool if ok(r, d)]
            if not fits:
                continue
            r = _pick(fits, d, served, used, cutoff)
            used.add(r.id)
            served.setdefault(r.id, []).append(d)
            picks = [random.randrange(len(g.get("options") or [None])) for g in (r.choices or [])]
            db.add(MealPlanEntry(day=d, slot=s, recipe_id=r.id, choices=picks))
        d += timedelta(days=1)
    db.commit()
    return entries_between(db, body.start, body.end)


def _sources(parts: list[dict]) -> str:
    """« Quiche · Gratin ×2 »"""
    counts: dict[str, int] = {}
    for p in parts:
        if p.get("source"):
            counts[p["source"]] = counts.get(p["source"], 0) + 1
    return " · ".join(f"{s} ×{n}" if n > 1 else s for s, n in counts.items())


@router.post("/shopping", response_model=list[ShoppingOut])
def generate_shopping(body: GenerateShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Ajoute à la liste de courses les ingrédients des recettes de la période, sans rien effacer.

    Les mêmes ingrédients sont regroupés en un seul article, quantités additionnées
    (« Lardons — 350 g ») ; chaque article garde ses lignes d'origine. Une ligne déjà ajoutée
    (même repas) ne l'est pas une deuxième fois ; un plat prévu deux fois compte deux fois.
    Les articles cochés ne sont pas modifiés.
    """
    ensure_unlocked(db)
    snapshot(db, "Avant « Faire la liste »")
    items = list(db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id)))
    done: set[tuple] = set()
    for i in items:
        for p in i.parts or []:
            done.add((p.get("entry"), p["text"].lower()))
        if not i.parts:  # ancien article ou article ajouté à la main
            done.add(("old", i.text.lower(), i.source))
    groups = {group_key((i.parts or [{"text": i.text}])[0]["text"]): i for i in items if not i.checked}
    pos = max((i.position for i in items), default=0)
    for e in entries_between(db, body.start, body.end):
        if not e.recipe or e.leftover_of:  # restes : déjà achetés avec le repas d'origine
            continue
        lines = list(e.recipe.ingredients) + [x for o in chosen_options(e) for x in o.get("ingredients", [])]
        for ing in lines:
            ing = ing.strip()
            if not ing or (e.id, ing.lower()) in done or ("old", ing.lower(), e.recipe.name) in done:
                continue
            done.add((e.id, ing.lower()))
            part = {"text": ing, "source": e.recipe.name, "entry": e.id}
            key = group_key(ing)
            item = groups.get(key) if key else None
            if item is None:
                pos += 1
                item = ShoppingItem(text=ing, source=e.recipe.name, position=pos, parts=[part],
                                    store_id=remembered_store(db, ing))
                db.add(item)
                if key:
                    groups[key] = item
                continue
            parts = list(item.parts or []) or [{"text": item.text, "source": item.source}]
            parts.append(part)
            item.parts = parts
            item.text = merged_text([p["text"] for p in parts])
            item.source = _sources(parts)
    db.commit()
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.checked, ShoppingItem.position)).all()
