from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..ingredients import group_key, ingredient_key
from ..models import AppSetting, IngredientStore, ShoppingItem, ShoppingSnapshot, Store, User
from ..schemas import ShoppingIn, ShoppingLockOut, ShoppingOut, ShoppingPatch, SnapshotOut
from ..security import current_user

router = APIRouter(prefix="/api/shopping", tags=["courses"])


def remembered_store(db: Session, text: str) -> int | None:
    # clé de regroupement (« 2 c. à soupe d'huile » = « huile »), puis l'ancienne clé : choix déjà mémorisés
    for key in dict.fromkeys((group_key(text), ingredient_key(text))):
        row = db.get(IngredientStore, key) if key else None
        if row:
            return row.store_id
    return None


def remember_store(db: Session, text: str, store_id: int | None) -> None:
    key = group_key(text)
    if not key:
        return
    row = db.get(IngredientStore, key)
    if store_id is None:
        if row:
            db.delete(row)
    elif row:
        row.store_id = store_id
    else:
        db.add(IngredientStore(key=key, store_id=store_id))


# --- Blocage de la liste ---------------------------------------------------
# Une fois la liste bloquée, plus d'ajout ni de suppression (ni « Faire la liste ») :
# on peut seulement cocher les articles et choisir leur magasin.

LOCK_KEY = "shopping_lock"


def lock_state(db: Session) -> ShoppingLockOut:
    row = db.get(AppSetting, LOCK_KEY)
    v = row.value if row and isinstance(row.value, dict) else None
    if not v:
        return ShoppingLockOut(locked=False)
    return ShoppingLockOut(locked=True, by=str(v.get("by", "")), at=v.get("at"))


def ensure_unlocked(db: Session) -> None:
    if lock_state(db).locked:
        raise HTTPException(409, "La liste de courses est bloquée : débloquez-la pour la modifier.")


@router.get("/lock", response_model=ShoppingLockOut)
def get_lock(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return lock_state(db)


@router.post("/lock", response_model=ShoppingLockOut)
def lock(db: Session = Depends(get_db), user: User = Depends(current_user)):
    state = lock_state(db)
    if state.locked:
        return state
    value = {"by": user.display_name or user.username, "at": datetime.now(timezone.utc).isoformat()}
    row = db.get(AppSetting, LOCK_KEY)
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=LOCK_KEY, value=value))
    db.commit()
    return lock_state(db)


@router.delete("/lock", response_model=ShoppingLockOut)
def unlock(db: Session = Depends(get_db), _: User = Depends(current_user)):
    row = db.get(AppSetting, LOCK_KEY)
    if row:
        db.delete(row)
        db.commit()
    return ShoppingLockOut(locked=False)


# --- Historique -------------------------------------------------------------

KEEP_SNAPSHOTS = 40
AUTO_EVERY = timedelta(minutes=30)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _state(db: Session) -> list[dict]:
    rows = db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id))
    return [{"text": i.text, "checked": i.checked, "source": i.source, "store_id": i.store_id,
             "parts": list(i.parts or [])} for i in rows]


def snapshot(db: Session, reason: str, auto: bool = False) -> None:
    """Mémorise la liste actuelle avant de la modifier.

    auto=True : sauvegarde de fond, au plus une toutes les 30 minutes (ajouts, cases cochées…).
    Rien n'est enregistré si la liste est vide ou identique à la dernière sauvegarde.
    """
    items = _state(db)
    if not items:
        return
    last = db.scalars(select(ShoppingSnapshot).order_by(ShoppingSnapshot.id.desc()).limit(1)).first()
    if last:
        if last.items == items:
            return
        if auto and datetime.now(timezone.utc) - _aware(last.created_at) < AUTO_EVERY:
            return
    db.add(ShoppingSnapshot(reason=reason, items=items))
    db.flush()
    old = db.scalars(select(ShoppingSnapshot.id).order_by(ShoppingSnapshot.id.desc()).offset(KEEP_SNAPSHOTS)).all()
    if old:
        db.execute(delete(ShoppingSnapshot).where(ShoppingSnapshot.id.in_(old)))


@router.get("/history", response_model=list[SnapshotOut])
def history(db: Session = Depends(get_db), _: User = Depends(current_user)):
    out = []
    for s in db.scalars(select(ShoppingSnapshot).order_by(ShoppingSnapshot.id.desc())):
        todo = [i["text"] for i in s.items if not i.get("checked")]
        out.append(SnapshotOut(
            id=s.id, created_at=_aware(s.created_at), reason=s.reason, count=len(s.items),
            checked=len(s.items) - len(todo), preview=(todo or [i["text"] for i in s.items])[:6],
        ))
    return out


@router.post("/history/{sid}/restore", response_model=list[ShoppingOut])
def restore(sid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Remplace la liste par une sauvegarde (l'état actuel est sauvegardé avant : on peut revenir)."""
    snap = db.get(ShoppingSnapshot, sid)
    if not snap:
        raise HTTPException(404, "Sauvegarde introuvable")
    ensure_unlocked(db)
    items = list(snap.items)
    snapshot(db, "Avant restauration")
    db.execute(delete(ShoppingItem))
    stores = set(db.scalars(select(Store.id)))
    for pos, i in enumerate(items, start=1):
        db.add(ShoppingItem(
            text=str(i.get("text", ""))[:500], checked=bool(i.get("checked")), source=str(i.get("source", ""))[:300],
            store_id=i.get("store_id") if i.get("store_id") in stores else None, position=pos,
            parts=list(i.get("parts") or []),
        ))
    db.commit()
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id)).all()


# --- Liste ------------------------------------------------------------------


@router.get("", response_model=list[ShoppingOut])
def list_items(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id)).all()


@router.post("", response_model=ShoppingOut, status_code=201)
def add_item(body: ShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    ensure_unlocked(db)
    snapshot(db, "Sauvegarde automatique", auto=True)
    pos = (db.scalar(select(func.max(ShoppingItem.position))) or 0) + 1
    data = body.model_dump(exclude_unset=True)
    if "store_id" in data:
        store_id = data["store_id"]
        if store_id is not None and not db.get(Store, store_id):
            store_id = None
        if store_id is not None:
            remember_store(db, body.text, store_id)
    else:
        store_id = remembered_store(db, body.text)
    it = ShoppingItem(text=body.text.strip(), source=body.source, position=pos, store_id=store_id)
    db.add(it)
    db.commit()
    return it


@router.patch("/{iid}", response_model=ShoppingOut)
def patch_item(iid: int, body: ShoppingPatch, db: Session = Depends(get_db), _: User = Depends(current_user)):
    it = db.get(ShoppingItem, iid)
    if not it:
        raise HTTPException(404, "Article introuvable")
    data = body.model_dump(exclude_unset=True)
    if data.get("text") and data["text"].strip() != it.text:
        ensure_unlocked(db)  # bloquée : on coche et on choisit le magasin, mais on ne réécrit pas
    snapshot(db, "Sauvegarde automatique", auto=True)
    if "store_id" in data:
        if data["store_id"] is not None and not db.get(Store, data["store_id"]):
            raise HTTPException(404, "Magasin introuvable")
        it.store_id = data["store_id"]
        remember_store(db, it.text, it.store_id)  # le choix vaut pour les prochaines fois
    if data.get("text"):
        it.text = data["text"].strip()
    if data.get("checked") is not None:
        it.checked = data["checked"]
    db.commit()
    return it


@router.delete("/{iid}", status_code=204)
def delete_item(iid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    ensure_unlocked(db)
    it = db.get(ShoppingItem, iid)
    if it:
        snapshot(db, "Sauvegarde automatique", auto=True)
        db.delete(it)
        db.commit()


@router.post("/clear")
def clear(checked_only: bool = True, db: Session = Depends(get_db), _: User = Depends(current_user)):
    ensure_unlocked(db)
    snapshot(db, "Avant « Retirer les articles cochés »" if checked_only else "Avant « Tout vider »")
    stmt = delete(ShoppingItem)
    if checked_only:
        stmt = stmt.where(ShoppingItem.checked.is_(True))
    db.execute(stmt)
    db.commit()
    return {"ok": True}
