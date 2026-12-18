from sqlalchemy.orm import Session

from .models import AppSetting

DEFAULTS = {"slots": ["lunch", "dinner"], "week_start": 0, "household_name": "Chez nous",
            "home_assistant": True, "calendar": True}


def get_all(db: Session) -> dict:
    out = dict(DEFAULTS)
    for row in db.query(AppSetting).all():
        if row.key in out:
            out[row.key] = row.value
    return out


def set_value(db: Session, key: str, value) -> None:
    row = db.get(AppSetting, key)
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=key, value=value))
