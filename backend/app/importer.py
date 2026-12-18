"""Import de recettes depuis une URL (schema.org / ~500 sites supportés) ou du JSON."""
import io
import json
import logging
import re
import uuid
from pathlib import Path

import httpx
from PIL import Image
from recipe_scrapers import scrape_html

from .config import get_settings

log = logging.getLogger("mealmanager.import")
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/17.0 Safari/605.1.15"
)


class ImportError_(Exception):
    pass


def _safe(fn, default=None):
    try:
        v = fn()
        return v if v not in (None, "", []) else default
    except Exception:  # les scrapers lèvent des exceptions variées
        return default


def _minutes(v) -> int | None:
    if v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        return int(v) or None
    m = re.match(r"P(?:T)?(?:(\d+)H)?(?:(\d+)M)?", str(v))  # ISO 8601 (PT1H30M)
    if m and (m.group(1) or m.group(2)):
        return int(m.group(1) or 0) * 60 + int(m.group(2) or 0)
    digits = re.findall(r"\d+", str(v))
    return int(digits[0]) if digits else None


def save_image_bytes(data: bytes) -> str:
    """Redimensionne et enregistre une image en WebP. Retourne le nom de fichier."""
    img = Image.open(io.BytesIO(data))
    img = img.convert("RGB")
    img.thumbnail((1600, 1600))
    name = f"{uuid.uuid4().hex}.webp"
    img.save(get_settings().images_dir / name, "WEBP", quality=82, method=4)
    return name


def delete_image(name: str) -> None:
    if name and "/" not in name:
        p: Path = get_settings().images_dir / name
        p.unlink(missing_ok=True)


def download_image(url: str, client: httpx.Client) -> str:
    try:
        r = client.get(url, timeout=15)
        r.raise_for_status()
        return save_image_bytes(r.content)
    except Exception as exc:
        log.info("Image non récupérée (%s): %s", url, exc)
        return ""


def _split_lines(v) -> list[str]:
    if isinstance(v, str):
        return [line.strip() for line in v.splitlines() if line.strip()]
    return [str(x).strip() for x in (v or []) if str(x).strip()]


def _servings(s) -> str:
    raw = _safe(lambda: s.schema.data.get("recipeYield"))
    if isinstance(raw, list):
        raw = raw[0] if raw else ""
    if raw:
        return str(raw).strip()
    y = str(_safe(s.yields, "") or "")
    return y.replace("servings", "portions").replace("serving", "portion").replace("items", "pièces")


def import_from_url(url: str) -> dict:
    if not re.match(r"^https?://", url):
        raise ImportError_("L'adresse doit commencer par http:// ou https://")
    with httpx.Client(headers={"User-Agent": UA, "Accept-Language": "fr-FR,fr;q=0.9"},
                      follow_redirects=True, timeout=20) as client:
        try:
            r = client.get(url)
            r.raise_for_status()
        except httpx.HTTPError as exc:
            raise ImportError_(f"Impossible de télécharger la page : {exc}") from exc
        try:
            s = scrape_html(r.text, org_url=str(r.url), supported_only=False)
        except Exception as exc:
            raise ImportError_("Aucune recette trouvée sur cette page") from exc

        name = _safe(s.title)
        ingredients = _safe(s.ingredients, [])
        if not name or not ingredients:
            raise ImportError_("Aucune recette exploitable trouvée sur cette page")

        tags: list[str] = []
        for fn in (s.category, s.cuisine):
            v = _safe(fn)
            if v:
                tags += [t.strip() for t in str(v).split(",") if t.strip()]
        kw = _safe(s.keywords, [])
        if isinstance(kw, str):
            kw = kw.split(",")
        tags += [t.strip() for t in kw if t.strip()][:6]
        seen, uniq = set(), []
        for t in tags:
            if t.lower() not in seen and len(t) < 40:
                seen.add(t.lower())
                uniq.append(t)

        image_url = _safe(s.image)
        image = download_image(image_url, client) if image_url else ""

    return {
        "name": name,
        "description": _safe(s.description, "") or "",
        "image": image,
        "source_url": url,
        "servings": _servings(s),
        "prep_time": _minutes(_safe(s.prep_time)),
        "cook_time": _minutes(_safe(s.cook_time)),
        "total_time": _minutes(_safe(s.total_time)),
        "ingredients": _split_lines(ingredients),
        "instructions": _split_lines(_safe(s.instructions_list, []) or _safe(s.instructions, "")),
        "tags": uniq[:10],
    }


def import_from_json(raw: str) -> list[dict]:
    """Accepte un objet schema.org Recipe, une liste, ou un export MealManager."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ImportError_("JSON invalide") from exc
    items = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
    out = []
    for it in items:
        if not isinstance(it, dict):
            continue
        typ = it.get("@type", "Recipe")
        if (isinstance(typ, list) and "Recipe" not in typ) or (isinstance(typ, str) and typ != "Recipe"):
            continue
        instr = it.get("recipeInstructions", it.get("instructions", []))
        if isinstance(instr, list):
            instr = [i.get("text", "") if isinstance(i, dict) else str(i) for i in instr]
        kw = it.get("keywords", it.get("tags", []))
        if isinstance(kw, str):
            kw = [k.strip() for k in kw.split(",")]
        name = it.get("name")
        if not name:
            continue
        out.append({
            "name": name,
            "description": it.get("description", "") or "",
            "source_url": it.get("url", it.get("source_url", "")) or "",
            "servings": str(it.get("recipeYield", it.get("servings", "")) or ""),
            "prep_time": _minutes(it.get("prepTime", it.get("prep_time"))),
            "cook_time": _minutes(it.get("cookTime", it.get("cook_time"))),
            "total_time": _minutes(it.get("totalTime", it.get("total_time"))),
            "ingredients": _split_lines(it.get("recipeIngredient", it.get("ingredients", []))),
            "choices": it.get("choices") if isinstance(it.get("choices"), list) else [],
            "instructions": _split_lines(instr),
            "tags": [k for k in kw if k][:10],
            "notes": it.get("notes", "") or "",
        })
    if not out:
        raise ImportError_("Aucune recette trouvée dans ce JSON")
    return out
