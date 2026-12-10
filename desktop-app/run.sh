#!/usr/bin/env bash
# Run without Docker (macOS / Linux). Needs Python 3.10+.
set -e
cd "$(dirname "$0")/backend"
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
echo "Paper Trader running at http://localhost:8000"
exec uvicorn app:app --port 8000
