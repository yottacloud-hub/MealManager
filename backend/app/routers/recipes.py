import unicodedata

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import importer, recipe_history
from ..db import get_db
from ..models import Recipe, RecipeVersion, Store, User
from ..schemas import (ImportJsonIn, ImportUrlIn, RecipeBulkIn, RecipeIn, RecipeOut, RecipePatch, RecipeSummary,
                       RecipeVersionOut)
from ..security import current_user
from .shopping import remember_store

router = APIRouter(prefix="/api/recipes", tags=["recipes"])


def _norm(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


def _get(db: Session, rid: int) -> Recipe:
    r = db.get(Recipe, rid)
    if not r:
        raise HTTPException(404, "Recette introuvable")
    return r


def _remember_all(db: Session, body: RecipeIn) -> None:
    _remember_stores(db, body.ingredients, body.ingredient_stores)
    for g, gs in zip(body.choices, body.choice_stores or []):
        for o, os_ in zip(g.options, gs):
            _remember_stores(db, o.ingredients, os_)


def _remember_stores(db: Session, ingredients: list[str], stores: list[int | None] | None) -> None:
    if stores is None:
        return
    valid = set(db.scalars(select(Store.id)))
    for text, sid in zip(ingredients, stores):
        if not text.strip() or sid is None:  # None : inchangé
            continue
        if sid == 0:  # 0 : aucun magasin
            remember_store(db, text, None)
        elif sid in valid:
            remember_store(db, text, sid)


def _clean_choices(groups: list) -> list:
    out = []
    for g in groups or []:
        opts = []
        for o in g.get("options", []):
            name = (o.get("name") or "").strip()
            ings = [x.strip() for x in o.get("ingredients", []) if x and x.strip()]
            if name or ings:
                opts.append({"name": name or ings[0], "ingredients": ings})
        if opts:
            out.append({"label": (g.get("label") or "").strip(), "options": opts})
    return out


def _clean_tags(raw: list[str]) -> list[str]:
    """Sans doublons à la casse et aux accents près (« plat » = « Plat »)."""
    tags: dict[str, str] = {}
    for t in raw:
        t = " ".join(t.split())
        if t:
            tags.setdefault(_norm(t), t)
    return sorted(tags.values(), key=_norm)


def _clean(data: dict) -> dict:
    data.pop("ingredient_stores", None)
    data.pop("choice_stores", None)
    data["choices"] = _clean_choices(data.get("choices", []))
    data["ingredients"] = [x.strip() for x in data.get("ingredients", []) if x.strip()]
    data["instructions"] = [x.strip() for x in data.get("instructions", []) if x.strip()]
    data["tags"] = _clean_tags(data.get("tags", []))
    return data


@router.get("", response_model=list[RecipeSummary])
def list_recipes(q: str = "", tag: str = "", favorite: bool = False,
                 db: Session = Depends(get_db), _: User = Depends(current_user)):
    rows = db.scalars(select(Recipe).order_by(Recipe.name)).all()
    nq = _norm(q.strip())
    out = []
    for r in rows:
        if favorite and not r.favorite:
            continue
        if tag and tag.lower() not in (t.lower() for t in r.tags):
            continue
        if nq:
            hay = _norm(" ".join([r.name, r.description, " ".join(r.tags), " ".join(r.ingredients)]))
            if not all(w in hay for w in nq.split()):
                continue
        out.append(r)
    return out


@router.get("/tags", response_model=list[str])
def list_tags(db: Session = Depends(get_db), _: User = Depends(current_user)):
    tags: dict[str, str] = {}
    for t in db.scalars(select(Recipe.tags)).all():
        for x in t or []:
            tags.setdefault(x.lower(), x)
    return sorted(tags.values(), key=str.lower)


@router.get("/export")
def export_recipes(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return [RecipeOut.model_validate(r).model_dump(mode="json")
            for r in db.scalars(select(Recipe).order_by(Recipe.name))]


@router.post("/bulk")
def bulk_update(body: RecipeBulkIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Plusieurs recettes d'un coup : catégories, difficulté, favori ou suppression."""
    rows = db.scalars(select(Recipe).where(Recipe.id.in_(body.ids))).all()
    if body.delete:
        for r in rows:
            recipe_history.save(db, r, "Avant suppression", user)
            db.delete(r)
        db.commit()
        return {"deleted": len(rows)}
    # orthographe existante reprise pour les catégories ajoutées (« vegetarien » -> « Végétarien »)
    known = {_norm(t): t for r in db.scalars(select(Recipe)) for t in r.tags}
    add = [known.get(_norm(t), t.strip()) for t in body.add_tags if t.strip()]
    remove = {_norm(t) for t in body.remove_tags}
    for r in rows:
        if add or remove or body.difficulty is not None:
            recipe_history.save(db, r, "Avant classement groupé", user)
        if add or remove:
            r.tags = _clean_tags([t for t in r.tags if _norm(t) not in remove] + add)
        if body.difficulty is not None:
            r.difficulty = body.difficulty or None
        if body.favorite is not None:
            r.favorite = body.favorite
    db.commit()
    return {"updated": len(rows)}


# --- Historique ---------------------------------------------------------------


def _version_out(v: RecipeVersion, after: dict | None) -> RecipeVersionOut:
    d = v.data
    return RecipeVersionOut(
        id=v.id, recipe_id=v.recipe_id, created_at=recipe_history.aware(v.created_at), reason=v.reason, user=v.user,
        name=d.get("name") or v.name, image=d.get("image") or "", changes=recipe_history.changes(d, after),
        ingredients=d.get("ingredients") or [], instructions=d.get("instructions") or [], tags=d.get("tags") or [],
    )


@router.get("/history/deleted", response_model=list[RecipeVersionOut])
def deleted_recipes(db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Recettes supprimées encore récupérables (leur dernière version)."""
    existing = set(db.scalars(select(Recipe.id)))
    seen: set[int] = set()
    out = []
    for v in db.scalars(select(RecipeVersion).order_by(RecipeVersion.id.desc())):
        if v.recipe_id in existing or v.recipe_id in seen:
            continue
        seen.add(v.recipe_id)
        out.append(_version_out(v, None))
    return out


@router.post("/history/{vid}/restore", response_model=RecipeOut)
def restore_version(vid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    v = db.get(RecipeVersion, vid)
    if not v:
        raise HTTPException(404, "Version introuvable")
    r = recipe_history.restore(db, v, user)
    db.commit()
    return r


@router.get("/{rid}/history", response_model=list[RecipeVersionOut])
def recipe_versions(rid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    r = _get(db, rid)
    after = recipe_history.state(r)
    out = []
    for v in db.scalars(select(RecipeVersion).where(RecipeVersion.recipe_id == rid).order_by(RecipeVersion.id.desc())):
        item = _version_out(v, after)
        after = v.data
        if item.changes:  # versions sans différence de contenu (ex. restaurée puis supprimée) : inutiles à lister
            out.append(item)
    return out


@router.get("/{rid}", response_model=RecipeOut)
def get_recipe(rid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    return _get(db, rid)


@router.post("", response_model=RecipeOut, status_code=201)
def create_recipe(body: RecipeIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    r = Recipe(**_clean(body.model_dump()), created_by=user.id)
    db.add(r)
    _remember_all(db, body)
    db.commit()
    return r


@router.put("/{rid}", response_model=RecipeOut)
def update_recipe(rid: int, body: RecipeIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    r = _get(db, rid)
    data = _clean(body.model_dump())
    recipe_history.save(db, r, "Modification", user)
    previous = r.image
    for k, v in data.items():
        setattr(r, k, v)
    _remember_all(db, body)
    db.flush()
    if previous != r.image:
        recipe_history.release_image(db, previous)  # gardée tant qu'une version l'utilise
    db.commit()
    return r


@router.patch("/{rid}", response_model=RecipeOut)
def patch_recipe(rid: int, body: RecipePatch, db: Session = Depends(get_db), _: User = Depends(current_user)):
    r = _get(db, rid)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(r, k, (v or None) if k == "difficulty" else v)
    db.commit()
    return r


@router.delete("/{rid}", status_code=204)
def delete_recipe(rid: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    r = _get(db, rid)
    recipe_history.save(db, r, "Avant suppression", user)  # récupérable (photo comprise)
    db.delete(r)
    db.commit()


@router.post("/images", status_code=201)
async def upload_image(file: UploadFile = File(...), _: User = Depends(current_user)):
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "Image trop lourde (15 Mo max)")
    try:
        name = await run_in_threadpool(importer.save_image_bytes, data)
    except Exception:
        raise HTTPException(400, "Format d'image non reconnu")
    return {"image": name}


@router.post("/import/url", response_model=RecipeOut, status_code=201)
async def import_url(body: ImportUrlIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    url = body.url.strip()
    existing = db.scalar(select(Recipe).where(Recipe.source_url == url))
    if existing:
        raise HTTPException(409, f"Cette recette existe déjà : « {existing.name} »")
    try:
        data = await run_in_threadpool(importer.import_from_url, url)
    except importer.ImportError_ as exc:
        raise HTTPException(422, str(exc))
    r = Recipe(**_clean(data), created_by=user.id)
    db.add(r)
    db.commit()
    return r


@router.post("/import/json", response_model=list[RecipeSummary], status_code=201)
def import_json(body: ImportJsonIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    try:
        items = importer.import_from_json(body.json_text)
    except importer.ImportError_ as exc:
        raise HTTPException(422, str(exc))
    created = []
    for data in items:
        r = Recipe(**_clean(data), created_by=user.id)
        db.add(r)
        created.append(r)
    db.commit()
    return created
