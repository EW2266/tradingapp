"""Paper Trader web API (FastAPI). Serves the React UI from ./static when it has been built."""
import threading
import time
import traceback
import uuid
from datetime import datetime
from pathlib import Path
from typing import Literal

import yaml
from fastapi import Body, FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from trader import __version__
from trader.broker import get_broker
from trader.common import ROOT, default_home, deep_update, ensure_dirs, load_config, read_json
from trader.data import cached_prices
from trader.ledger import ledger_path, load_ledger, mark_to_market, save_ledger
from trader.planted import planted_config, planted_loader
from trader.research import run_research
from trader.today import approve, close_position, list_tickets, reject, run_today

Source = Literal["demo", "market"]
app = FastAPI(title="Paper Trader", version=__version__)

# ---- config per data source ------------------------------------------------------------------

def get_cfg(source: str):
    base = default_home()
    cfg = load_config(home=base)
    cfg["_home"] = base / source
    ensure_dirs(cfg["_home"])
    if source == "demo":
        cfg = planted_config(cfg)
    return cfg


def loader_for(source, cfg):
    return planted_loader if source == "demo" else None


def last_prices(source, cfg, led):
    prices = dict(led.get("last_prices", {}))
    for s in led["positions"]:
        try:
            df = planted_loader(s) if source == "demo" else cached_prices(cfg, s)
            if df is not None:
                prices[s] = float(df["close"].iloc[-1])
        except Exception:
            pass
    return prices


# ---- background jobs (one at a time, so the ledger is never written twice at once) ------------

JOBS: dict[str, dict] = {}
LOCK = threading.Lock()


def _running():
    return next((j for j in JOBS.values() if j["status"] == "running"), None)


def start_job(kind, source, fn):
    with LOCK:
        if (r := _running()):
            raise HTTPException(409, f"A {r['kind']} job is already running. Wait for it to finish.")
        job = {"id": uuid.uuid4().hex[:10], "kind": kind, "source": source, "status": "running",
               "started": datetime.now().isoformat(timespec="seconds"), "finished": None, "log": [], "error": None}
        JOBS[job["id"]] = job

    def log(msg):
        job["log"].append(f"{datetime.now():%H:%M:%S}  {msg}")

    def run():
        try:
            fn(log)
            job["status"] = "done"
        except Exception as e:
            job["status"], job["error"] = "error", str(e)
            log(f"Error: {e}")
            traceback.print_exc()
        job["finished"] = datetime.now().isoformat(timespec="seconds")

    threading.Thread(target=run, daemon=True).start()
    return job


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in JOBS:
        raise HTTPException(404, "No such job")
    return JOBS[job_id]


@app.get("/api/jobs")
def current_job():
    return {"running": _running()}


# ---- endpoints -------------------------------------------------------------------------------

@app.get("/api/status")
def status(source: Source = "demo"):
    cfg = get_cfg(source)
    led = load_ledger(cfg)
    prices = last_prices(source, cfg, led)
    equity = mark_to_market(led, prices)
    positions = []
    for s, p in led["positions"].items():
        px = prices.get(s, p["avg_price"])
        positions.append({"symbol": s, "qty": p["qty"], "avg_price": p["avg_price"], "last_price": px,
                          "value": p["qty"] * px, "pnl": p["qty"] * (px - p["avg_price"]),
                          "stop": p.get("stop"), "ticket": p.get("ticket"), "strategy": p.get("strategy")})
    approved = read_json(cfg["_home"] / "approved.json", None)
    tickets = list_tickets(cfg, days=60)
    broker = get_broker(cfg)
    return {
        "version": __version__, "source": source, "broker": broker.name, "live": broker.live,
        "starting_equity": cfg["account"]["starting_equity"], "equity": equity, "cash": led["cash"],
        "positions": positions, "equity_marks": led.get("equity_marks", {}),
        "last_research": approved["run_at"] if approved else None,
        "approved_count": len(approved["strategies"]) if approved else 0,
        "approved": [{"id": a["id"], "family_name": a["family_name"], "oos_net_sharpe": a["oos_net_sharpe"]}
                     for a in (approved or {}).get("strategies", [])],
        "pending_tickets": sum(t["status"] == "pending_approval" for t in tickets),
        "job": _running(),
    }


def _slim(run):
    for r in run.get("results", []):
        r.pop("oos_inpos_returns", None)
    return run


@app.post("/api/research")
def research(source: Source = "demo"):
    cfg = get_cfg(source)
    return start_job("research", source, lambda log: run_research(cfg, loader_for(source, cfg), log=log))


@app.get("/api/research/latest")
def research_latest(source: Source = "demo"):
    cfg = get_cfg(source)
    runs = sorted((cfg["_home"] / "runs").glob("research-*.json"))
    if not runs:
        return {"run": None}
    return {"run": _slim(read_json(runs[-1], {}))}


@app.post("/api/today")
def today(source: Source = "demo"):
    cfg = get_cfg(source)
    return start_job("today", source, lambda log: run_today(cfg, loader_for(source, cfg), log=log))


@app.get("/api/tickets")
def tickets(source: Source = "demo"):
    return {"tickets": list_tickets(get_cfg(source), days=60)}


@app.post("/api/tickets/{ticket_id}/approve")
def approve_ticket(ticket_id: str, source: Source = "demo", body: dict = Body(...)):
    if _running():
        raise HTTPException(409, "Wait for the running job to finish.")
    try:
        return approve(get_cfg(source), ticket_id, body.get("confirm", ""), log=lambda *_: None)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except (ValueError, RuntimeError) as e:
        raise HTTPException(400, str(e))


@app.post("/api/tickets/{ticket_id}/reject")
def reject_ticket(ticket_id: str, source: Source = "demo"):
    try:
        return reject(get_cfg(source), ticket_id)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/positions/close")
def close(source: Source = "demo", body: dict = Body(...)):
    if _running():
        raise HTTPException(409, "Wait for the running job to finish.")
    cfg = get_cfg(source)
    led = load_ledger(cfg)
    sym = body.get("symbol", "")
    px = last_prices(source, cfg, led).get(sym)
    if px is None:
        raise HTTPException(400, f"No recent price for {sym}")
    try:
        return {"fills": close_position(cfg, sym, px)}
    except KeyError as e:
        raise HTTPException(404, str(e))


@app.get("/api/ledger")
def ledger(source: Source = "demo"):
    led = load_ledger(get_cfg(source))
    return {"history": list(reversed(led["history"])), "cash": led["cash"], "equity_marks": led.get("equity_marks", {})}


@app.post("/api/ledger/reset")
def ledger_reset(source: Source = "demo", body: dict = Body(...)):
    if body.get("confirm") != "reset":
        raise HTTPException(400, "Send {\"confirm\": \"reset\"} to wipe the paper ledger.")
    cfg = get_cfg(source)
    p = ledger_path(cfg)
    if p.exists():
        p.rename(p.with_name(f"paper_ledger.backup-{int(time.time())}.json"))
    for t in (cfg["_home"] / "tickets").glob("*.json"):
        t.unlink()
    return {"ok": True}


EDITABLE = {"account", "universe", "costs", "research", "today", "limits", "data"}


@app.get("/api/config")
def get_config():
    cfg = load_config(home=default_home())
    return {k: v for k, v in cfg.items() if k in EDITABLE | {"mode"}}


@app.put("/api/config")
def put_config(body: dict = Body(...)):
    bad = set(body) - EDITABLE
    if bad:
        raise HTTPException(400, f"Cannot change: {', '.join(sorted(bad))}")
    path = default_home() / "config.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    current = yaml.safe_load(path.read_text()) if path.exists() else {}
    deep_update(current, body)
    path.write_text(yaml.safe_dump(current, sort_keys=False))
    return get_config()


@app.delete("/api/config")
def reset_config():
    path = default_home() / "config.yaml"
    if path.exists():
        path.unlink()
    return get_config()


@app.get("/api/concepts")
def concepts():
    idx = yaml.safe_load(open(ROOT / "concepts" / "index.yaml", encoding="utf-8"))
    return [{"key": k, "title": v["title"], "body": (ROOT / "concepts" / v["file"]).read_text(encoding="utf-8")}
            for k, v in idx.items()]


# ---- UI ----------------------------------------------------------------------------------------

STATIC = Path(__file__).resolve().parent / "static"
if STATIC.exists():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = STATIC / path
        return FileResponse(f if path and f.is_file() else STATIC / "index.html")
