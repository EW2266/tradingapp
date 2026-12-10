@echo off
REM Run without Docker (Windows). Needs Python 3.10+.
cd /d "%~dp0backend"
if not exist .venv python -m venv .venv
call .venv\Scripts\activate
pip install -q -r requirements.txt
echo Paper Trader running at http://localhost:8000
uvicorn app:app --port 8000
