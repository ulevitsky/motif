"""Versioned enhancement profiles and prompt version provenance."""
from alembic import op
import sqlalchemy as sa

revision = "c23e5f6a7b89"
down_revision = "b12d4e5f6a78"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("enhancement_profile_versions",
                    sa.Column("profile_id", sa.String(), primary_key=True),
                    sa.Column("version", sa.Integer(), primary_key=True),
                    sa.Column("document", sa.JSON(), nullable=False))
    op.create_table("variant_enhancements",
                    sa.Column("version_id", sa.Integer(), sa.ForeignKey("pair_versions.id", ondelete="CASCADE"), primary_key=True),
                    sa.Column("metadata_json", sa.JSON(), nullable=False))


def downgrade():
    op.drop_table("variant_enhancements")
    op.drop_table("enhancement_profile_versions")
