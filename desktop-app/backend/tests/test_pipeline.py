"""End-to-end test on the synthetic demo market (no network).  Run: pytest backend/tests"""
import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["PAPER_TRADER_HOME"] = tempfile.mkdtemp()

from fastapi.testclient import TestClient  # noqa: E402

import app as webapp  # noqa: E402
from trader.stats import deflated_sharpe, sharpe  # noqa: E402
from trader.today import monte_carlo  # noqa: E402

client = TestClient(webapp.app)


def wait(job):
    for _ in range(600):
        j = client.get(f"/api/jobs/{job['id']}").json()
        if j["status"] != "running":
            assert j["status"] == "done", j
            return j
        time.sleep(0.5)
    raise TimeoutError


def test_full_flow():
    wait(client.post("/api/research?source=demo").json())
    run = client.get("/api/research/latest?source=demo").json()["run"]
    status = {r["id"]: r["status"] for r in run["results"]}
    # the planted momentum edge must be found; pure noise must not pass
    assert any(v == "APPROVED" for k, v in status.items() if k.endswith("EDGE_MOM") and not k.startswith("mean_reversion"))
    assert not any(v == "APPROVED" for k, v in status.items() if "NOISE" in k)

    wait(client.post("/api/today?source=demo").json())
    tickets = client.get("/api/tickets?source=demo").json()["tickets"]
    pending = [t for t in tickets if t["status"] == "pending_approval"]
    assert pending, "expected a ticket on the planted edge"
    t = pending[0]
    assert client.post(f"/api/tickets/{t['id']}/approve?source=demo", json={"confirm": "no"}).status_code == 400
    r = client.post(f"/api/tickets/{t['id']}/approve?source=demo", json={"confirm": "yes"})
    assert r.status_code == 200 and r.json()["status"] == "filled_paper"
    assert client.post(f"/api/tickets/{t['id']}/approve?source=demo", json={"confirm": "yes"}).status_code == 400

    st = client.get("/api/status?source=demo").json()
    assert st["positions"] and st["live"] is False
    sym = st["positions"][0]["symbol"]
    assert client.post("/api/positions/close?source=demo", json={"symbol": sym}).status_code == 200
    assert not client.get("/api/status?source=demo").json()["positions"]
    assert len(client.get("/api/ledger?source=demo").json()["history"]) == 2


def test_config_roundtrip():
    c = client.put("/api/config", json={"limits": {"max_open_positions": 3}}).json()
    assert c["limits"]["max_open_positions"] == 3
    assert client.put("/api/config", json={"mode": "live"}).status_code == 400
    assert client.delete("/api/config").json()["limits"]["max_open_positions"] == 5


def test_stats_and_mc():
    assert sharpe([0.01, -0.01, 0.02], 252) > 0
    assert monte_carlo([0.001] * 10, 5, 0.05, 0.0003, 100) is None
    import numpy as np
    r = np.random.default_rng(0).normal(0, 0.01, 1000)
    assert 0 <= deflated_sharpe(r, 10, 1e-4) <= 1


def test_market_path_with_fake_prices(monkeypatch):
    """Exercise the market-data path (incl. pairs and exit tickets) with synthetic prices instead of the network."""
    import numpy as np
    import pandas as pd
    import trader.research as research
    import trader.today as today
    from trader.data import synthetic_prices

    def fake(cfg, s, **_):
        if s == "B":  # cointegrated with A
            a = synthetic_prices(seed=11)
            noise = np.random.default_rng(3).normal(0, 0.01, len(a))
            spread = pd.Series(noise).ewm(alpha=0.2).mean().values
            c = a["close"] * np.exp(spread)
            return a.assign(open=c, high=c * 1.005, low=c * 0.995, close=c)
        return synthetic_prices(**{"A": dict(seed=11), "M": dict(seed=5, planted_momentum=0.08)}[s])

    monkeypatch.setattr(research, "get_prices", fake)
    monkeypatch.setattr(today, "get_prices", fake)
    client.put("/api/config", json={"universe": {"stocks_etfs": ["M"], "crypto": [], "pairs": [["A", "B"]]},
                                    "research": {"permutations": 300}})
    try:
        wait(client.post("/api/research?source=market").json())
        run = client.get("/api/research/latest?source=market").json()["run"]
        ids = {r["id"] for r in run["results"]}
        assert "pairs:A~B" in ids and "tsmom:M" in ids
        pair = next(r for r in run["results"] if r["id"] == "pairs:A~B")
        assert "beta" in pair and "adf_p" in pair
        wait(client.post("/api/today?source=market").json())
        pend = [t for t in client.get("/api/tickets?source=market").json()["tickets"] if t["status"] == "pending_approval"]
        for t in pend:
            client.post(f"/api/tickets/{t['id']}/approve?source=market", json={"confirm": "yes"})
        # force an exit check: pretend the opening ticket's signal is now off by changing params to an impossible lookback
        cfg = webapp.get_cfg("market")
        led = today.load_ledger(cfg)
        if led["positions"]:
            tid = next(iter(led["positions"].values()))["ticket"]
            path, doc, t = today.find_ticket(cfg, tid)
            t["params"] = {"lookback": 100000} if t["strategy"].startswith("tsmom") else t["params"]
            today.write_json(path, doc)
            j = wait(client.post("/api/today?source=market").json())
            if t["strategy"].startswith("tsmom"):
                exits = [x for x in client.get("/api/tickets?source=market").json()["tickets"]
                         if x.get("kind") == "exit" and x["status"] == "pending_approval"]
                assert exits, j["log"]
                r = client.post(f"/api/tickets/{exits[0]['id']}/approve?source=market", json={"confirm": "yes"})
                assert r.status_code == 200, r.text
                assert not client.get("/api/status?source=market").json()["positions"]
    finally:
        client.delete("/api/config")
