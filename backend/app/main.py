import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal, migrate
from .models import User
from .routers import auth, integrations, planner, recipes, shopping, stores
from .security import hash_password, verify_password
from .version import VERSION

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("mealmanager")
settings = get_settings()


def ensure_local_admin() -> None:
    if not (settings.admin_username and settings.admin_password):
        return
    with SessionLocal() as db:
        uname = settings.admin_username.strip().lower()
        u = db.scalar(select(User).where(User.username == uname))
        if not u:
            u = User(username=uname, display_name=settings.admin_username, source="local", is_admin=True)
            db.add(u)
        if u.source == "local" and not verify_password(settings.admin_password, u.password_hash or "x$0$0"):
            u.password_hash = hash_password(settings.admin_password)
        u.is_admin = True
        db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    migrate()
    ensure_local_admin()
    log.info("MealManager %s démarré (LDAP: %s)", VERSION, "activé" if settings.ldap_enabled else "désactivé")
    yield


app = FastAPI(title="MealManager", version=VERSION, lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)

for r in (auth.router, recipes.router, planner.router, shopping.router, stores.router, integrations.router):
    app.include_router(r)


def _read_build() -> str:
    """Identifiant de la compilation de l'interface (écrit par Vite dans build.json)."""
    try:
        return str(json.loads((settings.static_dir / "build.json").read_text())["build"])
    except (OSError, ValueError, KeyError):
        return ""


BUILD = _read_build()


class MethodOverride:
    """POST + en-tête X-HTTP-Method-Override -> PUT / PATCH / DELETE.

    Les WAF stricts (Sophos XG, règle 911100) n'autorisent que GET et POST :
    l'interface envoie donc ses modifications en POST en précisant la vraie méthode.
    Une requête inter-sites ne peut pas ajouter cet en-tête sans pré-vérification CORS.
    """

    ALLOWED = {b"PUT", b"PATCH", b"DELETE"}

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] == "POST":
            for k, v in scope["headers"]:
                if k == b"x-http-method-override" and v.upper() in self.ALLOWED:
                    scope = dict(scope, method=v.upper().decode())
                    break
        await self.app(scope, receive, send)


app.add_middleware(MethodOverride)


@app.middleware("http")
async def build_header(request: Request, call_next):
    # L'interface compare cet identifiant au sien : différent = nouvelle version déployée,
    # elle se met à jour toute seule (cache hors ligne de l'iPhone compris).
    response = await call_next(request)
    if BUILD and request.url.path.startswith("/api/"):
        response.headers["X-App-Build"] = BUILD
    return response


@app.get("/api/health", include_in_schema=False)
def health():
    return {"status": "ok", "version": VERSION, "build": BUILD}


app.mount("/media", StaticFiles(directory=settings.images_dir), name="media")

# --- Interface web (SPA compilée) ---
static = settings.static_dir
if (static / "assets").exists():
    app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")


# Fichiers sans empreinte dans leur nom : jamais gardés en cache (ni par le téléphone,
# ni par un proxy), sinon l'iPhone ne voit pas qu'une nouvelle version existe.
NO_CACHE = {"Cache-Control": "no-cache, no-store, must-revalidate"}
NO_CACHE_FILES = {"index.html", "sw.js", "registerSW.js", "manifest.webmanifest", "build.json"}


@app.exception_handler(404)
async def spa_fallback(request: Request, exc):
    path = request.url.path
    if path.startswith(("/api/", "/media/", "/assets/")):
        detail = getattr(exc, "detail", "Introuvable")
        return JSONResponse({"detail": detail}, status_code=404)
    candidate = (static / path.lstrip("/")).resolve()
    if candidate.is_file() and static.resolve() in candidate.parents:
        return FileResponse(candidate, headers=NO_CACHE if candidate.name in NO_CACHE_FILES else None)
    name = path.rsplit("/", 1)[-1]
    if name.startswith("apple-touch-icon") and name.endswith(".png"):
        # iOS essaie aussi /apple-touch-icon-120x120.png, -precomposed, etc.
        return FileResponse(static / "apple-touch-icon.png")
    if "." in name:
        # fichier absent : vraie 404 (et non la page HTML, que iOS prendrait pour une image)
        return JSONResponse({"detail": "Introuvable"}, status_code=404)
    index = static / "index.html"
    if index.exists():
        return FileResponse(index, headers=NO_CACHE)
    return JSONResponse({"detail": "Interface non compilée"}, status_code=404)
