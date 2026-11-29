"""Optional single-user authentication.

Enabled when ``RSSA_AUTH_USER`` and a password are configured:

* ``RSSA_AUTH_PASSWORD_HASH``: PBKDF2 hash from ``python -m rssa hash-password``
  (preferred; the plain password never has to be stored), or
* ``RSSA_AUTH_PASSWORD``: the plain password (hashed in memory at start-up).

``RSSA_SESSION_SECRET`` signs session cookies. Set it explicitly when more than one
instance serves the app (e.g. serverless); otherwise a random per-process secret is used
and sessions end when the process restarts.

When enabled, every ``/api/*`` route except ``/api/auth/*`` and ``/api/health``
requires a valid session cookie. The web app's static files stay public (they hold
no data); the app shows the login page until ``/api/auth/me`` succeeds.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import threading
import time
from dataclasses import dataclass, field
from http.cookies import SimpleCookie

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

log = logging.getLogger("rssa.auth")

COOKIE = "rssa_session"
PBKDF2_ITERATIONS = 310_000


# ------------------------------------------------------------------ passwords
def hash_password(password: str, iterations: int = PBKDF2_ITERATIONS, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
    return f"pbkdf2_sha256${iterations}${b64(salt)}${b64(dk)}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        algo, iters, salt_b64, hash_b64 = encoded.split("$")
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt_b64), int(iters))
        return hmac.compare_digest(dk, base64.b64decode(hash_b64))
    except (ValueError, TypeError):
        return False


# --------------------------------------------------------------------- config
@dataclass
class AuthConfig:
    user: str | None = None
    password_hash: str | None = None
    secret: bytes = field(default_factory=lambda: secrets.token_bytes(32))
    ttl_s: int = 12 * 3600
    max_failures: int = 8
    window_s: int = 600

    @property
    def enabled(self) -> bool:
        return bool(self.user and self.password_hash)


def load_config() -> AuthConfig:
    user = os.environ.get("RSSA_AUTH_USER") or None
    pw_hash = os.environ.get("RSSA_AUTH_PASSWORD_HASH") or None
    if not pw_hash and os.environ.get("RSSA_AUTH_PASSWORD"):
        pw_hash = hash_password(os.environ["RSSA_AUTH_PASSWORD"])
    cfg = AuthConfig(user=user, password_hash=pw_hash,
                     ttl_s=int(float(os.environ.get("RSSA_SESSION_HOURS", "12")) * 3600))
    secret = os.environ.get("RSSA_SESSION_SECRET")
    if secret:
        cfg.secret = secret.encode()
    elif cfg.enabled:
        log.warning("RSSA_SESSION_SECRET not set: sessions are valid only for this process")
    if cfg.enabled:
        log.info("authentication enabled for user %r", user)
    return cfg


# --------------------------------------------------------------------- tokens
def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def make_token(user: str, cfg: AuthConfig, now: float | None = None) -> str:
    payload = {"u": user, "exp": int((now or time.time()) + cfg.ttl_s), "n": secrets.token_hex(4)}
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64(hmac.new(cfg.secret, body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_token(token: str | None, cfg: AuthConfig, now: float | None = None) -> dict | None:
    if not token or "." not in token:
        return None
    body, sig = token.rsplit(".", 1)
    want = _b64(hmac.new(cfg.secret, body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, want):
        return None
    try:
        payload = json.loads(_unb64(body))
    except (ValueError, TypeError):
        return None
    if payload.get("u") != cfg.user or payload.get("exp", 0) < (now or time.time()):
        return None
    return payload


def _cookie_from_headers(headers) -> str | None:
    raw = headers.get("cookie")
    if not raw:
        return None
    jar = SimpleCookie()
    try:
        jar.load(raw)
    except Exception:  # noqa: BLE001 - malformed cookie header
        return None
    m = jar.get(COOKIE)
    return m.value if m else None


# ----------------------------------------------------------------- middleware
PUBLIC_API = ("/api/auth/", "/api/health")


class AuthMiddleware:
    """Pure ASGI guard: rejects unauthenticated /api requests with 401."""

    def __init__(self, app, config: AuthConfig):
        self.app = app
        self.config = config

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and self.config.enabled:
            path = scope.get("path", "")
            if path.startswith("/api/") and not path.startswith(PUBLIC_API):
                headers = {k.decode().lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
                if read_token(_cookie_from_headers(headers), self.config) is None:
                    resp = JSONResponse({"detail": "authentication required"}, status_code=401)
                    await resp(scope, receive, send)
                    return
        await self.app(scope, receive, send)


# --------------------------------------------------------------------- routes
class LoginReq(BaseModel):
    username: str
    password: str


class _Limiter:
    def __init__(self):
        self.lock = threading.Lock()
        self.fails: dict[str, list[float]] = {}

    def blocked(self, key: str, cfg: AuthConfig) -> bool:
        now = time.time()
        with self.lock:
            hits = [t for t in self.fails.get(key, []) if now - t < cfg.window_s]
            self.fails[key] = hits
            return len(hits) >= cfg.max_failures

    def fail(self, key: str) -> None:
        with self.lock:
            self.fails.setdefault(key, []).append(time.time())

    def clear(self, key: str) -> None:
        with self.lock:
            self.fails.pop(key, None)


def _client_key(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "?"


def _is_https(request: Request) -> bool:
    return request.headers.get("x-forwarded-proto", request.url.scheme) == "https"


def make_router(cfg: AuthConfig) -> APIRouter:
    router = APIRouter(prefix="/api/auth")
    limiter = _Limiter()

    @router.get("/me")
    def me(request: Request):
        if not cfg.enabled:
            return {"auth_enabled": False, "user": None}
        payload = read_token(request.cookies.get(COOKIE), cfg)
        if payload is None:
            return JSONResponse({"auth_enabled": True, "user": None}, status_code=401)
        return {"auth_enabled": True, "user": payload["u"], "expires": payload["exp"]}

    @router.post("/login")
    def login(req: LoginReq, request: Request, response: Response):
        if not cfg.enabled:
            return {"auth_enabled": False, "user": None}
        key = _client_key(request)
        if limiter.blocked(key, cfg):
            return JSONResponse({"detail": "too many attempts, try again later"}, status_code=429)
        ok_user = hmac.compare_digest(req.username.strip().encode(), (cfg.user or "").encode())
        ok_pass = verify_password(req.password, cfg.password_hash or "")
        if not (ok_user and ok_pass):
            limiter.fail(key)
            time.sleep(0.4)  # slow down guessing
            return JSONResponse({"detail": "access denied"}, status_code=401)
        limiter.clear(key)
        token = make_token(cfg.user, cfg)
        response.set_cookie(COOKIE, token, max_age=cfg.ttl_s, httponly=True, samesite="lax",
                            secure=_is_https(request), path="/")
        return {"auth_enabled": True, "user": cfg.user, "expires": int(time.time() + cfg.ttl_s)}

    @router.post("/logout")
    def logout(response: Response):
        response.delete_cookie(COOKIE, path="/")
        return {"ok": True}

    return router
