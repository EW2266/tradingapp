"""Today: which approved strategies fire today, GARCH stop, Monte Carlo + Kelly size,
portfolio VaR and your limits. Output = trade tickets that wait for your approval.
Also proposes exit tickets for open positions whose signal has switched off."""
from datetime import date

import numpy as np
import pandas as pd

from .broker import get_broker
from .common import cost_rate, read_json, write_json
from .data import get_prices
from .ledger import load_ledger, mark_to_market, save_ledger
from .strategies import FAMILY_BY_KEY


def garch_sigma(returns, window):
    """One-day-ahead volatility from GARCH(1,1) (lecture 9: Volatility Modeling)."""
    from arch import arch_model
    r = returns.dropna().iloc[-window:] * 100
    res = arch_model(r, vol="GARCH", p=1, q=1, mean="Constant", dist="normal").fit(disp="off")
    f = res.forecast(horizon=1, reindex=False)
    sigma = float(np.sqrt(f.variance.values[-1, 0])) / 100
    return sigma, {k: round(float(v), 6) for k, v in res.params.items()}


def monte_carlo(pool, horizon, stop_pct, cost, n_paths, seed=0):
    """Bootstrap the strategy's out-of-sample daily returns into n_paths trades of `horizon` days.
    A path that touches -stop_pct is closed at the stop."""
    pool = np.asarray(pool, float)
    if len(pool) < 30:
        return None
    rng = np.random.default_rng(seed)
    draws = rng.choice(pool, size=(n_paths, horizon), replace=True)
    paths = np.cumprod(1 + draws, axis=1) - 1
    hit = (paths <= -stop_pct).any(axis=1)
    outcome = np.where(hit, -stop_pct, paths[:, -1]) - 2 * cost
    wins, losses = outcome[outcome > 0], outcome[outcome <= 0]
    p = len(wins) / n_paths
    b = float(wins.mean()) if len(wins) else 0.0
    a = float(-losses.mean()) if len(losses) else 1e-9
    kelly = p / a - (1 - p) / b if (b > 0 and a > 0) else (-1.0 if b == 0 else 1.0)
    return {"p_win": round(p, 4), "avg_win": round(b, 5), "avg_loss": round(a, 5),
            "stop_hit_rate": round(float(hit.mean()), 4), "kelly_full": round(float(kelly), 4),
            "p5": round(float(np.percentile(outcome, 5)), 5), "median": round(float(np.median(outcome)), 5)}


def portfolio_var(book, returns, conf):
    """Historical-simulation and parametric one-day VaR (lecture 7: Value At Risk Models).
    book: {symbol: signed notional}; returns: DataFrame of daily returns."""
    syms = [s for s in book if s in returns.columns and book[s] != 0]
    if not syms:
        return 0.0, 0.0
    R = returns[syms].dropna().iloc[-500:]
    w = np.array([book[s] for s in syms])
    pnl = R.values @ w
    hist = float(-np.quantile(pnl, 1 - conf))
    from scipy.stats import norm
    sd = float(np.sqrt(w @ R.cov().values @ w))
    param = float(norm.ppf(conf) * sd - pnl.mean())
    return max(hist, 0.0), max(param, 0.0)


def _legs(strat, side, notional, prices, beta=None):
    syms = strat["symbols"]
    if len(syms) == 1:
        s = syms[0]
        return [{"symbol": s, "side": "BUY" if side > 0 else "SELL", "notional": round(notional, 2),
                 "qty": round(side * notional / prices[s], 6), "ref_price": prices[s]}]
    a, b = syms
    wa, wb = 1 / (1 + abs(beta)), abs(beta) / (1 + abs(beta))
    sb = -np.sign(beta) * side
    return [{"symbol": a, "side": "BUY" if side > 0 else "SELL", "notional": round(notional * wa, 2),
             "qty": round(side * notional * wa / prices[a], 6), "ref_price": prices[a]},
            {"symbol": b, "side": "BUY" if sb > 0 else "SELL", "notional": round(notional * wb, 2),
             "qty": round(sb * notional * wb / prices[b], 6), "ref_price": prices[b]}]


# ---- ticket storage -------------------------------------------------------------------------

def _ticket_path(cfg, ticket_id):
    day = ticket_id[1:9]
    return cfg["_home"] / "tickets" / f"{day[:4]}-{day[4:6]}-{day[6:]}.json"


def find_ticket(cfg, ticket_id):
    path = _ticket_path(cfg, ticket_id)
    doc = read_json(path, None)
    t = next((x for x in (doc or {}).get("tickets", []) if x["id"] == ticket_id), None)
    return path, doc, t


def list_tickets(cfg, days=30):
    out = []
    for p in sorted((cfg["_home"] / "tickets").glob("*.json"), reverse=True)[:days]:
        out.extend(reversed(read_json(p, {"tickets": []})["tickets"]))
    return out


def check_stops(cfg, led, prices, log):
    broker = get_broker(cfg)
    for sym, p in list(led["positions"].items()):
        stop, px = p.get("stop"), prices.get(sym)
        if stop is None or px is None:
            continue
        if (p["qty"] > 0 and px <= stop) or (p["qty"] < 0 and px >= stop):
            broker.execute(cfg, led, [{"symbol": sym, "qty": -p["qty"], "ref_price": px}], "Stop-loss hit (paper)",
                           p.get("ticket"))
            log(f"Stop-loss hit (paper ledger): {sym} closed at {px:.4f}, beyond its stop {stop:.4f}. Position closed.")


def _exit_candidates(cfg, led, data):
    """Open positions whose strategy signal is now flat or reversed. Grouped by opening ticket (pairs = 2 legs)."""
    groups = {}
    for sym, p in led["positions"].items():
        if p.get("ticket"):
            groups.setdefault(p["ticket"], []).append(sym)
    out = []
    for tid, syms in groups.items():
        _, _, t = find_ticket(cfg, tid)
        if not t or t.get("kind", "entry") != "entry":
            continue
        fam = FAMILY_BY_KEY[t["strategy"].split(":")[0]]
        all_syms = [lg["symbol"] for lg in t["legs"]]
        if any(s not in data for s in all_syms):
            continue
        d = data[all_syms[0]] if fam.kind == "single" else {"a": data[all_syms[0]], "b": data[all_syms[1]]}
        pos, _ = fam.fn(d, t["params"], cfg["research"]["allow_short"], beta=t.get("beta"))
        now = float(pos.iloc[-1])
        opened = 1 if t["legs"][0]["side"] == "BUY" else -1
        if now == 0 or np.sign(now) != opened:
            out.append((t, syms, str(pos.index[-1].date())))
    return out


def run_today(cfg, loader=None, log=print):
    loader = loader or (lambda s: get_prices(cfg, s))
    tc, lim = cfg["today"], cfg["limits"]
    approved = read_json(cfg["_home"] / "approved.json", {"strategies": []})["strategies"]
    led = load_ledger(cfg)

    needed = set(led["positions"]) | {x for st in approved for x in st["symbols"]}
    for p in led["positions"].values():
        if p.get("ticket"):
            _, _, t = find_ticket(cfg, p["ticket"])
            if t:
                needed |= {lg["symbol"] for lg in t["legs"]}
    data, rets = {}, {}
    for s in sorted(needed):
        log(f"Loading prices for {s}")
        try:
            data[s] = loader(s)
        except Exception as e:
            log(f"Could not load {s}: {e}")
            continue
        rets[s] = data[s]["close"].pct_change()
    prices = {s: float(df["close"].iloc[-1]) for s, df in data.items()}
    returns = pd.DataFrame(rets)

    check_stops(cfg, led, prices, log)
    equity = mark_to_market(led, prices)
    today_key = date.today().isoformat()
    marks = led.setdefault("equity_marks", {})
    prev = [v for k, v in sorted(marks.items()) if k < today_key]
    marks[today_key] = round(equity, 2)
    led["last_prices"] = {s: round(px, 6) for s, px in prices.items()}
    save_ledger(cfg, led)
    log(f"Paper account equity: {equity:,.2f} (simulated, not a real account)")

    tpath = cfg["_home"] / "tickets" / f"{today_key}.json"
    old = read_json(tpath, {"tickets": []})["tickets"]
    keep = [t for t in old if t["status"] != "pending_approval"]
    tickets = []

    def next_id():
        return f"T{today_key.replace('-', '')}-{len(keep) + len(tickets) + 1:02d}"

    # exits first: they free up room under the limits
    for t, syms, asof in _exit_candidates(cfg, led, data):
        legs = []
        for s in syms:
            q = led["positions"][s]["qty"]
            legs.append({"symbol": s, "side": "SELL" if q > 0 else "BUY", "qty": round(-q, 6),
                         "ref_price": prices[s], "notional": round(abs(q) * prices[s], 2), "stop": None})
        tickets.append({"id": next_id(), "kind": "exit", "status": "pending_approval", "mode": "paper",
                        "strategy": t["strategy"], "family_name": t.get("family_name"), "params": t["params"],
                        "signal_asof": asof, "closes_ticket": t["id"], "legs": legs,
                        "reason": f"The {t['strategy']} signal is no longer active, so the strategy says to close."})
        log(f"· {t['strategy']}: signal switched off, proposing to close the position from {t['id']}")

    halted = prev and (equity / prev[-1] - 1) <= -lim["daily_loss_limit_pct"]
    if halted:
        log(f"Today's paper loss is beyond your {lim['daily_loss_limit_pct']:.0%} daily limit, so no new entries today.")
    elif not approved:
        log("No approved strategies: none passed all three gates in the last research run. No new entries today.")

    book = {s: p["qty"] * prices.get(s, p["avg_price"]) for s, p in led["positions"].items()}
    open_n = len({p.get("ticket") or s for s, p in led["positions"].items()})
    taken = set()
    for st in ([] if halted else approved):
        fam = FAMILY_BY_KEY[st["family"]]
        syms = st["symbols"]
        if any(s not in data for s in syms):
            log(f"· {st['id']}: no price data today, skipped"); continue
        d = data[syms[0]] if fam.kind == "single" else {"a": data[syms[0]], "b": data[syms[1]]}
        pos, ret = fam.fn(d, st["params"], cfg["research"]["allow_short"], beta=st.get("beta"))
        side = float(pos.iloc[-1])
        asof = str(pos.index[-1].date())
        if side == 0:
            log(f"· {st['id']}: no signal today"); continue
        if any(s in led["positions"] or s in taken for s in syms):
            log(f"· {st['id']}: {'/'.join(syms)} already held or already ticketed today, not doubling up"); continue
        if open_n >= lim["max_open_positions"]:
            log(f"· {st['id']}: already at your limit of {lim['max_open_positions']} open positions"); continue

        sigma, gparams = garch_sigma(ret, tc["garch_window_days"])
        stop_pct = tc["stop_sigma_mult"] * sigma * np.sqrt(tc["holding_days"])
        cost = cost_rate(cfg, syms[0]) * len(syms)
        mc = monte_carlo(st["oos_inpos_returns"], tc["holding_days"], stop_pct, cost, tc["mc_paths"])
        if mc is None:
            log(f"· {st['id']}: too few out-of-sample days in position for a Monte Carlo, skipped"); continue
        f = tc["kelly_fraction"] * mc["kelly_full"]
        if f <= 0:
            log(f"· {st['id']}: Kelly = {mc['kelly_full']:.3f} ≤ 0, so the right size is zero. No ticket."); continue
        f = min(f, lim["max_position_pct"], lim["max_risk_per_trade_pct"] / stop_pct)
        gross_now = sum(abs(v) for v in book.values())
        f = min(f, max(lim["max_gross_exposure_pct"] - gross_now / equity, 0))
        if f <= 0:
            log(f"· {st['id']}: total exposure is already at your limit"); continue
        notional = f * equity
        legs = _legs(st, 1 if side > 0 else -1, notional, prices, st.get("beta"))
        for lg in legs:
            px = lg["ref_price"]
            if fam.kind == "single":
                lg["stop"] = round(px * (1 - stop_pct) if lg["side"] == "BUY" else px * (1 + stop_pct), 6)
            else:  # a pair's stop is on the spread, not on single legs
                lg["stop"] = None

        def trial_book(scale):
            tb = dict(book)
            for lg in legs:
                tb[lg["symbol"]] = tb.get(lg["symbol"], 0) + scale * (lg["notional"] if lg["side"] == "BUY" else -lg["notional"])
            return tb

        scale, cap = 1.0, lim["max_portfolio_var_pct"] * equity
        trial = trial_book(scale)
        var_h, var_p = portfolio_var(trial, returns, lim["var_confidence"])
        while max(var_h, var_p) > cap and scale > 0.05:
            scale *= 0.8
            trial = trial_book(scale)
            var_h, var_p = portfolio_var(trial, returns, lim["var_confidence"])
        if max(var_h, var_p) > cap:
            log(f"· {st['id']}: adding this would push portfolio VaR over your limit. No ticket."); continue
        if scale < 1:
            for lg in legs:
                lg["notional"] = round(lg["notional"] * scale, 2); lg["qty"] = round(lg["qty"] * scale, 6)
        book = trial
        taken.update(syms)
        open_n += 1
        tickets.append({
            "id": next_id(), "kind": "entry", "status": "pending_approval", "mode": "paper", "strategy": st["id"],
            "family_name": st["family_name"], "source": st["source"], "params": st["params"],
            "beta": st.get("beta"), "signal_asof": asof,
            "legs": legs, "account_fraction": round(f * scale, 4), "equity_at_ticket": round(equity, 2),
            "garch": {"sigma_1d": round(sigma, 5), "params": gparams, "stop_pct": round(float(stop_pct), 5)},
            "monte_carlo": mc, "mc_paths": tc["mc_paths"], "holding_days": tc["holding_days"],
            "kelly_fraction_used": tc["kelly_fraction"],
            "var_1d": {"historical": round(var_h, 2), "parametric": round(var_p, 2), "limit": round(cap, 2),
                       "confidence": lim["var_confidence"]},
        })
        log(f"· {st['id']}: signal today, ticket created ({f * scale:.2%} of the account)")

    write_json(tpath, {"date": today_key, "tickets": keep + tickets})
    log(f"{len(tickets)} new ticket(s) waiting for your approval." if tickets else "No new tickets today.")
    return tickets


def approve(cfg, ticket_id, confirm, log=print):
    """Execute a ticket through the broker (paper only). confirm must be exactly 'yes'."""
    broker = get_broker(cfg)
    if str(confirm).strip().lower() != "yes":
        raise ValueError("Approval needs an explicit 'yes'.")
    path, doc, t = find_ticket(cfg, ticket_id)
    if t is None:
        raise KeyError(f"Ticket {ticket_id} not found")
    if t["status"] != "pending_approval":
        raise ValueError(f"Ticket {ticket_id} is already {t['status']}")
    led = load_ledger(cfg)
    if t.get("kind") == "exit":
        legs = [lg for lg in t["legs"] if lg["symbol"] in led["positions"]]
        for lg in legs:  # close whatever is actually held now
            lg["qty"] = -led["positions"][lg["symbol"]]["qty"]
        note = f"Exit approved (paper) {t['strategy']}"
        fills = broker.execute(cfg, led, legs, note, ticket_id)
    else:
        fills = broker.execute(cfg, led, t["legs"], f"Entry approved (paper) {t['strategy']}", ticket_id, t["strategy"])
    save_ledger(cfg, led)
    t["status"] = "filled_paper"
    t["fills"] = fills
    write_json(path, doc)
    log(f"Paper fill for {ticket_id}: {fills}")
    return t


def reject(cfg, ticket_id):
    path, doc, t = find_ticket(cfg, ticket_id)
    if t is None:
        raise KeyError(f"Ticket {ticket_id} not found")
    if t["status"] != "pending_approval":
        raise ValueError(f"Ticket {ticket_id} is already {t['status']}")
    t["status"] = "rejected_by_user"
    write_json(path, doc)
    return t


def close_position(cfg, symbol, price):
    """Manual close at the last known price, through the broker (paper)."""
    led = load_ledger(cfg)
    p = led["positions"].get(symbol)
    if not p:
        raise KeyError(f"No open position in {symbol}")
    fills = get_broker(cfg).execute(cfg, led, [{"symbol": symbol, "qty": -p["qty"], "ref_price": price}],
                                    "Closed manually (paper)", p.get("ticket"))
    save_ledger(cfg, led)
    return fills
