from fastapi.testclient import TestClient

from app.main import create_app


def test_spa_serving_traversal_safe_and_api_404(data_dir, tmp_path, monkeypatch):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text("<html>MOTIF-SPA</html>")
    (static / "favicon.svg").write_text("<svg/>")
    monkeypatch.setenv("MOTIF_STATIC_DIR", str(static))
    with TestClient(create_app()) as c:
        # SPA routes serve the shell
        assert "MOTIF-SPA" in c.get("/generate").text
        assert "MOTIF-SPA" in c.get("/").text
        # real static files inside the root are served
        assert c.get("/favicon.svg").text == "<svg/>"
        # traversal attempts fall back to the SPA, never the filesystem
        assert "MOTIF-SPA" in c.get("/..%2f..%2fetc%2fpasswd").text
        assert "MOTIF-SPA" in c.get("/%2e%2e/%2e%2e/etc/passwd").text
        # unknown API paths are 404s, not the SPA shell
        assert c.get("/api/typo").status_code == 404
        assert c.get("/api/health").status_code == 200
