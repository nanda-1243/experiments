# syntax=docker/dockerfile:1.7
# RSSA: one image serving the API and the built web app on $PORT (default 8765).
#   docker build -t rssa .
#   docker run -p 8765:8765 -e SPACETRACK_USER=... -e SPACETRACK_PASS=... rssa

ARG NODE_IMAGE=node:22-slim
ARG PYTHON_IMAGE=python:3.12-slim

# ---------------------------------------------------------------- web app
FROM ${NODE_IMAGE} AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
# Optional build secret "ca": extra CA bundle for builds behind a TLS-intercepting proxy.
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------------------------------------------------------------- runtime
FROM ${PYTHON_IMAGE}
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    RSSA_DATA_DIR=/tmp/rssa \
    RSSA_FRONTEND_DIST=/app/frontend/dist \
    RSSA_EPHEM_CACHE_MB=800 \
    NUMBA_CACHE_DIR=/app/numba-cache \
    PORT=8765
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi; \
    pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=web /web/dist /app/frontend/dist
# Run the test suite at build time: it validates the image and leaves the compiled
# Numba kernels in NUMBA_CACHE_DIR, so cold starts skip most JIT compilation
# (Numba recompiles only if the host CPU differs from the build machine's).
RUN python -m pytest -q tests && chmod -R a+rwX /app/numba-cache
# Bake a CelesTrak snapshot into the image (best effort): new instances copy it on
# start and only re-download once it is older than RSSA_REFRESH_HOURS.
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export SSL_CERT_FILE=/run/secrets/ca; fi; \
    (RSSA_DATA_DIR=/app/seed python -m rssa refresh && rm -rf /app/seed/raw) \
    || echo "seed download failed; the app will download at first start"
ENV RSSA_SEED_DB=/app/seed/rssa.duckdb
EXPOSE 8765
CMD ["sh", "-c", "exec python -m rssa serve --host 0.0.0.0 --port ${PORT:-8765}"]
