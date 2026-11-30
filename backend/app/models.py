from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Setting(Base):
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    doc: Mapped[dict] = mapped_column(JSON)


class Template(Base):
    __tablename__ = "templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    api_json: Mapped[dict] = mapped_column(JSON)
    slot_map: Mapped[dict] = mapped_column(JSON)
    inpaint_shaped: Mapped[bool] = mapped_column(Boolean, default=False)
    validated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class PromptPair(Base):
    __tablename__ = "prompt_pairs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PairVersion(Base):
    __tablename__ = "pair_versions"
    __table_args__ = (UniqueConstraint("pair_id", "version_no"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pair_id: Mapped[int] = mapped_column(ForeignKey("prompt_pairs.id", ondelete="CASCADE"))
    version_no: Mapped[int] = mapped_column(Integer)
    positive: Mapped[str] = mapped_column(Text)
    negative: Mapped[str] = mapped_column(Text)
    origin: Mapped[str] = mapped_column(String)
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Generation(Base):
    __tablename__ = "generations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    pair_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("pair_versions.id"), nullable=True
    )
    positive: Mapped[str] = mapped_column(Text)
    negative: Mapped[str] = mapped_column(Text)
    # plain int refs on purpose: history and re-run survive template/input deletion
    template_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    input_image_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    params_json: Mapped[dict] = mapped_column(JSON)
    rendered_json: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String, index=True)
    comfy_prompt_id: Mapped[str | None] = mapped_column(String, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class GenerationImage(Base):
    __tablename__ = "generation_images"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    generation_id: Mapped[int] = mapped_column(ForeignKey("generations.id", ondelete="CASCADE"))
    filename: Mapped[str] = mapped_column(String)
    path: Mapped[str] = mapped_column(String)
    meta: Mapped[dict] = mapped_column(JSON)


class InputImage(Base):
    __tablename__ = "input_images"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    filename: Mapped[str] = mapped_column(String)
    path: Mapped[str] = mapped_column(String)
    comfy_name: Mapped[str] = mapped_column(String)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ImageModel(Base):
    __tablename__ = "image_models"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    positive_instructions: Mapped[str] = mapped_column(Text, default="")
    negative_instructions: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    source_url: Mapped[str] = mapped_column(Text, default="")


class TemplateModel(Base):
    __tablename__ = "template_models"

    template_id: Mapped[int] = mapped_column(ForeignKey("templates.id", ondelete="CASCADE"), primary_key=True)
    model_id: Mapped[int] = mapped_column(ForeignKey("image_models.id"))


class EnhancementProfileVersion(Base):
    __tablename__ = "enhancement_profile_versions"

    profile_id: Mapped[str] = mapped_column(String, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    document: Mapped[dict] = mapped_column(JSON)


class VariantEnhancement(Base):
    """Enhancement provenance attached to an existing prompt pair version."""
    __tablename__ = "variant_enhancements"

    version_id: Mapped[int] = mapped_column(ForeignKey("pair_versions.id", ondelete="CASCADE"), primary_key=True)
    metadata_json: Mapped[dict] = mapped_column(JSON)
