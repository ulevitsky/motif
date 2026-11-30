import sqlite3

from alembic import command
from alembic.config import Config


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_upgrade_head_creates_all_tables(tmp_path):
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{tmp_path}/t.db")
    command.upgrade(cfg, "head")
    names = {
        row[0]
        for row in sqlite3.connect(tmp_path / "t.db").execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        )
    }
    assert {
        "enhancement_profile_versions",
        "variant_enhancements",
        "image_models",
        "template_models",
        "settings",
        "templates",
        "prompt_pairs",
        "pair_versions",
        "generations",
        "generation_images",
        "input_images",
    } <= names
