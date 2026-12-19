from collections.abc import Iterator

from sqlalchemy import create_engine, event, inspect, text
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
    # 2 : magasins (les tables stores / ingredient_stores sont créées par create_all)
    "ALTER TABLE shopping_items ADD COLUMN store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL",
    # 3 : double authentification
    "ALTER TABLE users ADD COLUMN mfa_enabled BOOLEAN NOT NULL DEFAULT 0;"
    "ALTER TABLE users ADD COLUMN mfa_secret VARCHAR(64) NOT NULL DEFAULT '';"
    "ALTER TABLE users ADD COLUMN mfa_pending_secret VARCHAR(64) NOT NULL DEFAULT '';"
    "ALTER TABLE users ADD COLUMN mfa_recovery JSON NOT NULL DEFAULT '[]';"
    "ALTER TABLE users ADD COLUMN mfa_last_step INTEGER NOT NULL DEFAULT 0",
    # 4 : ingrédients au choix (frites ou légumes…)
    "ALTER TABLE recipes ADD COLUMN choices JSON NOT NULL DEFAULT '[]';"
    "ALTER TABLE meal_plan ADD COLUMN choices JSON NOT NULL DEFAULT '[]'",
    # 5 : difficulté des recettes
    "ALTER TABLE recipes ADD COLUMN difficulty INTEGER",
    # 6 : historique de la liste de courses (table créée par create_all)
    "SELECT 1",
    # 7 : historique des recettes et du planning (tables créées par create_all)
    "SELECT 1",
    # 8 : regroupement des mêmes ingrédients dans la liste de courses
    "ALTER TABLE shopping_items ADD COLUMN parts JSON NOT NULL DEFAULT '[]'",
    # 9 : restes (un plat pour deux repas)
    "ALTER TABLE meal_plan ADD COLUMN leftover_of INTEGER REFERENCES meal_plan(id) ON DELETE CASCADE",
]


def migrate() -> None:
    from . import models  # noqa: F401  (enregistre les tables)

    fresh = "users" not in inspect(engine).get_table_names()
    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"))
        row = conn.execute(text("SELECT version FROM schema_version")).first()
        if row is None:
            # base neuve : create_all a déjà créé le schéma à jour
            current = len(MIGRATIONS) if fresh else 0
            conn.execute(text("INSERT INTO schema_version (version) VALUES (:v)"), {"v": current})
        else:
            current = row[0]
        for i, sql in enumerate(MIGRATIONS[current:], start=current + 1):
            for stmt in filter(None, (s.strip() for s in sql.split(";"))):
                conn.execute(text(stmt))
            conn.execute(text("UPDATE schema_version SET version = :v"), {"v": i})
