from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import ShoppingItem, User
from ..schemas import ShoppingIn, ShoppingOut, ShoppingPatch
from ..security import current_user

router = APIRouter(prefix="/api/shopping", tags=["courses"])


@router.get("", response_model=list[ShoppingOut])
def list_items(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return db.scalars(select(ShoppingItem).order_by(ShoppingItem.position, ShoppingItem.id)).all()


@router.post("", response_model=ShoppingOut, status_code=201)
def add_item(body: ShoppingIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    pos = (db.scalar(select(func.max(ShoppingItem.position))) or 0) + 1
    it = ShoppingItem(text=body.text.strip(), source=body.source, position=pos)
    db.add(it)
    db.commit()
    return it


@router.patch("/{iid}", response_model=ShoppingOut)
def patch_item(iid: int, body: ShoppingPatch, db: Session = Depends(get_db), _: User = Depends(current_user)):
    it = db.get(ShoppingItem, iid)
    if not it:
        raise HTTPException(404, "Article introuvable")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(it, k, v)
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
