from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(256), default="")
    email: Mapped[str] = mapped_column(String(256), default="")
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(16), default="ldap")  # ldap | local
    password_hash: Mapped[str] = mapped_column(String(256), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Double authentification (TOTP)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    mfa_secret: Mapped[str] = mapped_column(String(64), default="")
    mfa_pending_secret: Mapped[str] = mapped_column(String(64), default="")
    mfa_recovery: Mapped[list] = mapped_column(JSON, default=list)  # empreintes des codes de secours
    mfa_last_step: Mapped[int] = mapped_column(Integer, default=0)  # anti-rejeu


class Recipe(Base):
    __tablename__ = "recipes"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(300), index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    image: Mapped[str] = mapped_column(String(128), default="")
    source_url: Mapped[str] = mapped_column(String(1000), default="")
    servings: Mapped[str] = mapped_column(String(64), default="")
    prep_time: Mapped[int | None] = mapped_column(Integer, nullable=True)  # minutes
    cook_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ingredients: Mapped[list] = mapped_column(JSON, default=list)
    # Ingrédients au choix : [{"label": "Accompagnement",
    #   "options": [{"name": "Frites", "ingredients": [...]}, {"name": "Légumes", ...}]}]
    choices: Mapped[list] = mapped_column(JSON, default=list)
    instructions: Mapped[list] = mapped_column(JSON, default=list)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    rating: Mapped[int] = mapped_column(Integer, default=0)
    difficulty: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1 facile, 2 moyen, 3 difficile
    favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class RecipeVersion(Base):
    """État d'une recette avant une modification ou sa suppression (historique, restauration)."""

    __tablename__ = "recipe_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    recipe_id: Mapped[int] = mapped_column(Integer, index=True)  # sans clé étrangère : survit à la suppression
    name: Mapped[str] = mapped_column(String(300), default="")
    reason: Mapped[str] = mapped_column(String(120), default="")
    user: Mapped[str] = mapped_column(String(256), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class PlanSnapshot(Base):
    """État du planning sur une période (une semaine) avant une modification."""

    __tablename__ = "plan_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    start: Mapped[date] = mapped_column(Date, index=True)
    end: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(String(120), default="")
    user: Mapped[str] = mapped_column(String(256), default="")
    entries: Mapped[list] = mapped_column(JSON, default=list)


class MealPlanEntry(Base):
    __tablename__ = "meal_plan"
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[date] = mapped_column(Date, index=True)
    slot: Mapped[str] = mapped_column(String(16))  # breakfast | lunch | snack | dinner
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(300), default="")
    note: Mapped[str] = mapped_column(String(500), default="")
    position: Mapped[int] = mapped_column(Integer, default=0)
    choices: Mapped[list] = mapped_column(JSON, default=list)  # option retenue pour chaque choix de la recette
    # restes d'un autre repas (« il y en aura assez pour le soir ») : pas de courses en plus
    leftover_of: Mapped[int | None] = mapped_column(ForeignKey("meal_plan.id", ondelete="CASCADE"), nullable=True,
                                                    index=True)
    recipe: Mapped[Recipe | None] = relationship(lazy="joined")


class Store(Base):
    __tablename__ = "stores"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    color: Mapped[str] = mapped_column(String(16), default="#d9623b")
    position: Mapped[int] = mapped_column(Integer, default=0)


class IngredientStore(Base):
    """Mémorise le magasin choisi pour un ingrédient (clé normalisée : « lardons fumés »)."""
    __tablename__ = "ingredient_stores"
    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"))


class ShoppingItem(Base):
    __tablename__ = "shopping_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    text: Mapped[str] = mapped_column(String(500))
    checked: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(300), default="")  # nom de la recette d'origine
    store_id: Mapped[int | None] = mapped_column(ForeignKey("stores.id", ondelete="SET NULL"), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # lignes regroupées dans cet article : [{"text": "200 g de lardons", "source": "Quiche", "entry": 12}]
    parts: Mapped[list] = mapped_column(JSON, default=list)


class ShoppingSnapshot(Base):
    """État de la liste de courses avant une modification (historique, restauration)."""

    __tablename__ = "shopping_snapshots"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    reason: Mapped[str] = mapped_column(String(120), default="")
    items: Mapped[list] = mapped_column(JSON, default=list)


class ApiToken(Base):
    __tablename__ = "api_tokens"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    prefix: Mapped[str] = mapped_column(String(16))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_used: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AppSetting(Base):
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict | list | str | int | bool | None] = mapped_column(JSON, nullable=True)
