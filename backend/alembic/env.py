import os

from alembic import context
from sqlalchemy import create_engine, pool

from app.models import Base

target_metadata = Base.metadata


def get_url() -> str:
    return context.config.get_main_option("sqlalchemy.url") or (
        f"sqlite:///{os.environ.get('MOTIF_DATA_DIR', 'data')}/app.db"
    )


def run_migrations_online() -> None:
    url = get_url()
    path = url.removeprefix("sqlite:///")
    if path:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    connectable = create_engine(url, poolclass=pool.NullPool)
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    raise SystemExit("offline migrations not supported")
run_migrations_online()
