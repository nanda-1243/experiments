#!/usr/bin/env bash
# One-command start: create the Python venv, install deps, build the web app,
# then serve everything from http://${HOST:-127.0.0.1}:${PORT:-8765}.
# The first start downloads CelesTrak data (about 10 MB) into backend/data/.
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
if [ ! -x backend/.venv/bin/python ]; then
  "$PY" -m venv backend/.venv
fi
backend/.venv/bin/pip install -q --upgrade pip
backend/.venv/bin/pip install -q -r backend/requirements.txt
if [ ! -d frontend/node_modules ]; then
  (cd frontend && npm ci --no-audit --no-fund)
fi
(cd frontend && npm run build)
cd backend
exec .venv/bin/python -m rssa serve --host "${HOST:-127.0.0.1}" --port "${PORT:-8765}"
