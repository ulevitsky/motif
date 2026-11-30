"""Add image model guidance and optional workflow assignments.

Revision ID: b12d4e5f6a78
Revises: aa4eb9c9172a
"""
from alembic import op
import sqlalchemy as sa

revision = "b12d4e5f6a78"
down_revision = "aa4eb9c9172a"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "image_models",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("positive_instructions", sa.Text(), nullable=False),
        sa.Column("negative_instructions", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=False),
    )
    op.create_table(
        "template_models",
        sa.Column("template_id", sa.Integer(), sa.ForeignKey("templates.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("model_id", sa.Integer(), sa.ForeignKey("image_models.id"), nullable=False),
    )


def downgrade():
    op.drop_table("template_models")
    op.drop_table("image_models")
