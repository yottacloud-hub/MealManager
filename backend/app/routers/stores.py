from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Store, User
from ..schemas import StoreIn, StoreLookupIn, StoreOut, StorePatch
from ..security import current_user
from .shopping import remembered_store

router = APIRouter(prefix="/api/stores", tags=["magasins"])


@router.get("", response_model=list[StoreOut])
def list_stores(db: Session = Depends(get_db), _: User = Depends(current_user)):
    return db.scalars(select(Store).order_by(Store.position, Store.id)).all()


@router.post("/lookup", response_model=list[int | None])
def lookup(body: StoreLookupIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    """Magasin retenu pour chaque ingrédient (dans le même ordre)."""
    return [remembered_store(db, text) for text in body.items]


@router.post("", response_model=StoreOut, status_code=201)
def create_store(body: StoreIn, db: Session = Depends(get_db), _: User = Depends(current_user)):
    pos = (db.scalar(select(func.max(Store.position))) or 0) + 1
    st = Store(name=body.name.strip(), color=body.color, position=pos)
    db.add(st)
    db.commit()
    return st


@router.patch("/{sid}", response_model=StoreOut)
def patch_store(sid: int, body: StorePatch, db: Session = Depends(get_db), _: User = Depends(current_user)):
    st = db.get(Store, sid)
    if not st:
        raise HTTPException(404, "Magasin introuvable")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(st, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return st


@router.put("/order", response_model=list[StoreOut])
def reorder(ids: list[int], db: Session = Depends(get_db), _: User = Depends(current_user)):
    stores = {s.id: s for s in db.scalars(select(Store))}
    for i, sid in enumerate(ids):
        if sid in stores:
            stores[sid].position = i
    db.commit()
    return db.scalars(select(Store).order_by(Store.position, Store.id)).all()


@router.delete("/{sid}", status_code=204)
def delete_store(sid: int, db: Session = Depends(get_db), _: User = Depends(current_user)):
    st = db.get(Store, sid)
    if st:
        db.delete(st)  # articles -> sans magasin, mémorisations supprimées (clés étrangères)
        db.commit()
