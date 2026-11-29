import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    d = tmp_path / "data"
    d.mkdir()
    monkeypatch.setenv("MOTIF_DATA_DIR", str(d))
    return d


@pytest.fixture
def client(data_dir):
    with TestClient(create_app()) as c:
        yield c
