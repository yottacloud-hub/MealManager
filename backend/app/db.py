from collections.abc import Iterator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings

settings = get_settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
settings.images_dir.mkdir(parents=True, exist_ok=True)

engine = create_engine(
    f"sqlite:///{settings.db_path}", connect_args={"check_same_thread": False}
)


@event.listens_for(engine, "connect")
def _sqlite_pragmas(dbapi_conn, _):
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL")
    cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# Migrations versionnées : on ajoute simplement des entrées à la liste.
# Chaque migration est exécutée une seule fois, au démarrage du conteneur.
MIGRATIONS: list[str] = [
    # 1 : schéma initial créé par create_all (rien à faire)
    "SELECT 1",
]


def migrate() -> None:
    from . import models  # noqa: F401  (enregistre les tables)

    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"))
        row = conn.execute(text("SELECT version FROM schema_version")).first()
        current = row[0] if row else 0
        if row is None:
            conn.execute(text("INSERT INTO schema_version (version) VALUES (0)"))
        for i, sql in enumerate(MIGRATIONS[current:], start=current + 1):
            for stmt in filter(None, (s.strip() for s in sql.split(";"))):
                conn.execute(text(stmt))
            conn.execute(text("UPDATE schema_version SET version = :v"), {"v": i})
