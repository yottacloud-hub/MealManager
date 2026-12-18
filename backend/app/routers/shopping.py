from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..ingredients import ingredient_key
from ..models import IngredientStore, ShoppingItem, Store, User
from ..schemas import ShoppingIn, ShoppingOut, ShoppingPatch
from ..security import current_user

router = APIRouter(prefix="/api/shopping", tags=["courses"])


def remembered_store(db: Session, text: str) -> int | None:
    key = ingredient_key(text)
    row = db.get(IngredientStore, key) if key else None
    return row.store_id if row else None


def remember_store(db: Session, text: str, store_id: int | None) -> None:
    key = ingredient_key(text)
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


@router.get("", response_model=list[ShoppingOut])
def list_items(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id)).all()


@router.post("", response_model=ShoppingOut, status_code=201)
def add_item(body: ShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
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
    it = db.get(ShoppingItem, iid)
    if it:
        db.delete(it)
        db.commit()


@router.post("/clear")
def clear(checked_only: bool = True, db: Session = Depends(get_db), _: User = Depends(current_user)):
    stmt = delete(ShoppingItem)
    if checked_only:
        stmt = stmt.where(ShoppingItem.checked.is_(True))
    db.execute(stmt)
    db.commit()
    return {"ok": True}
