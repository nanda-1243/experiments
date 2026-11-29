import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from rssa import auth


def make_app(cfg: auth.AuthConfig) -> FastAPI:
    app = FastAPI()
    app.add_middleware(auth.AuthMiddleware, config=cfg)
    app.include_router(auth.make_router(cfg))

    @app.get("/api/secret")
    def secret():
        return {"data": 42}

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/")
    def index():
        return {"page": "spa"}

    return app


@pytest.fixture
def cfg():
    return auth.AuthConfig(user="admin", password_hash=auth.hash_password("s3cret!", iterations=1000),
                           max_failures=3)


def test_password_hash_roundtrip():
    h = auth.hash_password("pa$$ word", iterations=1000)
    assert h.startswith("pbkdf2_sha256$1000$")
    assert auth.verify_password("pa$$ word", h)
    assert not auth.verify_password("pa$$ wordx", h)
    assert not auth.verify_password("x", "garbage")


def test_token_sign_verify_tamper_expiry(cfg):
    tok = auth.make_token("admin", cfg)
    assert auth.read_token(tok, cfg)["u"] == "admin"
    body, sig = tok.rsplit(".", 1)
    assert auth.read_token(body + "." + sig[:-2] + "AA", cfg) is None
    other = auth.AuthConfig(user="admin", password_hash=cfg.password_hash)  # different secret
    assert auth.read_token(tok, other) is None
    assert auth.read_token(tok, cfg, now=time.time() + cfg.ttl_s + 5) is None


def test_login_flow(cfg):
    c = TestClient(make_app(cfg))
    assert c.get("/api/secret").status_code == 401
    assert c.get("/api/health").status_code == 200
    assert c.get("/").status_code == 200  # static app stays public
    assert c.get("/api/auth/me").status_code == 401
    assert c.post("/api/auth/login", json={"username": "admin", "password": "nope"}).status_code == 401
    r = c.post("/api/auth/login", json={"username": "admin", "password": "s3cret!"})
    assert r.status_code == 200 and r.json()["user"] == "admin"
    assert "httponly" in r.headers["set-cookie"].lower()
    assert c.get("/api/secret").json() == {"data": 42}
    assert c.get("/api/auth/me").json()["user"] == "admin"
    c.post("/api/auth/logout")
    assert c.get("/api/secret").status_code == 401


def test_rate_limit(cfg):
    c = TestClient(make_app(cfg))
    for _ in range(3):
        assert c.post("/api/auth/login", json={"username": "admin", "password": "x"}).status_code == 401
    r = c.post("/api/auth/login", json={"username": "admin", "password": "s3cret!"})
    assert r.status_code == 429


def test_disabled_is_open():
    c = TestClient(make_app(auth.AuthConfig()))
    assert c.get("/api/secret").status_code == 200
    assert c.get("/api/auth/me").json() == {"auth_enabled": False, "user": None}
