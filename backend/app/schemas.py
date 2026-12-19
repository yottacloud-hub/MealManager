from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SLOTS = ("breakfast", "lunch", "snack", "dinner")


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(ORM):
    id: int
    username: str
    display_name: str
    email: str
    is_admin: bool
    source: str
    mfa_enabled: bool = False


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class ChoiceOption(BaseModel):
    name: str = Field("", max_length=120)
    ingredients: list[str] = []


class ChoiceGroup(BaseModel):
    label: str = Field("", max_length=120)
    options: list[ChoiceOption] = []


class MfaCodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)
    mfa_token: str | None = None  # étape de connexion (sinon : session en cours)


class MfaSetupIn(BaseModel):
    mfa_token: str | None = None


class RecipeIn(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    description: str = ""
    image: str = ""
    source_url: str = ""
    servings: str = ""
    prep_time: int | None = None
    cook_time: int | None = None
    total_time: int | None = None
    ingredients: list[str] = []
    choices: list[ChoiceGroup] = []
    instructions: list[str] = []
    tags: list[str] = []
    notes: str = ""
    rating: int = Field(0, ge=0, le=5)
    difficulty: int | None = Field(None, ge=1, le=3)  # 1 facile, 2 moyen, 3 difficile
    favorite: bool = False
    # Magasin choisi pour chaque ingrédient (même ordre que ingredients). Retenu pour
    # l'ingrédient en général, pas seulement pour cette recette.
    # id = ce magasin, 0 = aucun magasin, None = ne rien changer.
    ingredient_stores: list[int | None] | None = None
    # même principe pour les ingrédients des options : [choix][option][ingrédient]
    choice_stores: list[list[list[int | None]]] | None = None


class RecipePatch(BaseModel):
    favorite: bool | None = None
    rating: int | None = Field(None, ge=0, le=5)
    difficulty: int | None = Field(None, ge=0, le=3)  # 0 = non renseignée


class RecipeBulkIn(BaseModel):
    """Modification groupée depuis la liste des recettes"""
    ids: list[int] = Field(min_length=1, max_length=2000)
    difficulty: int | None = Field(None, ge=0, le=3)  # 0 = retirer la difficulté
    add_tags: list[str] = []
    remove_tags: list[str] = []
    favorite: bool | None = None
    delete: bool = False


class RecipeSummary(ORM):
    id: int
    name: str
    description: str
    image: str
    tags: list[str]
    total_time: int | None
    prep_time: int | None
    cook_time: int | None
    rating: int
    difficulty: int | None = None
    favorite: bool
    choices: list[ChoiceGroup] = []


class RecipeOut(RecipeSummary):
    source_url: str
    servings: str
    ingredients: list[str]
    instructions: list[str]
    notes: str
    created_at: datetime
    updated_at: datetime


class ImportUrlIn(BaseModel):
    url: str


class ImportJsonIn(BaseModel):
    json_text: str


class PlanEntryIn(BaseModel):
    day: date
    slot: str
    recipe_id: int | None = None
    title: str = ""
    note: str = ""
    choices: list[int] = []
    leftovers: bool = False  # aussi pour le repas suivant (restes)


class PlanEntryPatch(BaseModel):
    day: date | None = None
    slot: str | None = None
    recipe_id: int | None = None
    title: str | None = None
    note: str | None = None
    choices: list[int] | None = None
    leftovers: bool | None = None  # ajoute / retire les restes au repas suivant


class PlanEntryOut(ORM):
    id: int
    day: date
    slot: str
    recipe_id: int | None
    title: str
    note: str
    choices: list[int] = []
    leftover_of: int | None = None
    recipe: RecipeSummary | None


class ShoppingIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    source: str = ""
    store_id: int | None = None  # absent : magasin mémorisé pour cet ingrédient


class ShoppingPatch(BaseModel):
    text: str | None = None
    checked: bool | None = None
    store_id: int | None = None  # null explicite = aucun magasin


class ShoppingPart(BaseModel):
    text: str
    source: str = ""
    qty: str = ""  # quantité seule (« 200 g »), pour le détail d'un article regroupé

    @model_validator(mode="after")
    def _qty(self):
        from .ingredients import format_amount, parse_quantity
        amount, unit, _ = parse_quantity(self.text)
        self.qty = format_amount(amount, unit) if amount is not None else ""
        return self


class ShoppingOut(ORM):
    id: int
    text: str
    checked: bool
    source: str
    store_id: int | None
    parts: list[ShoppingPart] = []


class RecipeVersionOut(BaseModel):
    id: int
    recipe_id: int
    created_at: datetime
    reason: str
    user: str
    name: str
    image: str
    changes: list[str]
    ingredients: list[str]
    instructions: list[str]
    tags: list[str]


class PlanSnapshotOut(BaseModel):
    id: int
    created_at: datetime
    start: date
    end: date
    reason: str
    user: str
    count: int
    meals: list[str]  # « lun. midi : Gratin dauphinois »


class SnapshotOut(BaseModel):
    id: int
    created_at: datetime
    reason: str
    count: int
    checked: int
    preview: list[str]


class StoreIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field("#d9623b", pattern=r"^#[0-9a-fA-F]{6}$")


class StorePatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    color: str | None = Field(None, pattern=r"^#[0-9a-fA-F]{6}$")


class StoreLookupIn(BaseModel):
    items: list[str] = Field(max_length=500)


class StoreOut(ORM):
    id: int
    name: str
    color: str
    position: int


class AutofillIn(BaseModel):
    start: date
    end: date
    difficulties: list[int] | None = None  # niveaux autorisés ; None = tous (y compris non renseignés)
    easy_weekdays: bool = False  # du lundi au vendredi : recettes faciles uniquement
    favorites_only: bool = False
    tags: list[str] = []  # types de plat : la recette doit avoir l'une de ces catégories (vide = toutes)
    avoid_weeks: int = Field(2, ge=0, le=8)  # pas de recette servie ces N dernières semaines (si possible)


class GenerateShoppingIn(BaseModel):
    start: date
    end: date


class TokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class TokenOut(ORM):
    id: int
    name: str
    prefix: str
    created_at: datetime
    last_used: datetime | None


class AppSettingsOut(BaseModel):
    slots: list[str]
    week_start: int  # 0 = lundi
    household_name: str
    home_assistant: bool
    calendar: bool
    pets_enabled: bool
    pets: list[str]
    pet_items: list[str]


class AppSettingsIn(BaseModel):
    slots: list[str] | None = None
    week_start: int | None = Field(None, ge=0, le=6)
    household_name: str | None = Field(None, max_length=80)
    home_assistant: bool | None = None
    calendar: bool | None = None
    pets_enabled: bool | None = None
    pets: list[str] | None = Field(None, max_length=10)
    pet_items: list[str] | None = Field(None, max_length=20)

    @field_validator("pets", "pet_items")
    @classmethod
    def _names(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        out: list[str] = []
        for x in v:
            x = " ".join(x.split())[:40]
            if x and x.casefold() not in {o.casefold() for o in out}:
                out.append(x)
        return out


class ShoppingLockOut(BaseModel):
    locked: bool
    by: str = ""
    at: datetime | None = None
