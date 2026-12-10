"""Research: walk-forward + luck test + costs. A strategy must pass all three gates."""
from datetime import datetime

import numpy as np
import pandas as pd

from .common import ann_factor, cost_rate, write_json
from .data import get_prices
from .stats import block_permutation_pvalue, deflated_sharpe, sharpe
from .strategies import FAMILIES, adf_pvalue, hedge_ratio

GATES = ("Out-of-sample", "Luck test", "Costs")


def strategy_returns(pos, ret, cost):
    """Trade yesterday's signal today. Costs are charged on every change in position."""
    held = pos.shift(1).fillna(0)
    gross = held * ret
    turnover = held.diff().abs().fillna(held.abs())
    return gross, gross - turnover * cost, held


def build_candidates(cfg, loader):
    """Yield (candidate_id, family, data, symbols)."""
    uni = cfg["universe"]
    singles = list(uni.get("stocks_etfs", []) or []) + list(uni.get("crypto", []) or [])
    for fam in FAMILIES:
        if fam.kind == "single":
            for s in singles:
                yield f"{fam.key}:{s}", fam, loader(s), [s]
        else:
            for a, b in uni.get("pairs", []) or []:
                yield f"{fam.key}:{a}~{b}", fam, {"a": loader(a), "b": loader(b)}, [a, b]


def _index_of(data):
    if "close" in data:
        return data["close"].dropna().index
    return data["a"]["close"].index.intersection(data["b"]["close"].index)


def walk_forward(fam, data, symbols, cfg):
    rc = cfg["research"]
    ann = max(ann_factor(s) for s in symbols)
    cost = cost_rate(cfg, symbols[0]) * len(symbols)
    idx = _index_of(data)
    min_train = int(rc["min_train_years"] * ann)
    if len(idx) < min_train + 2 * ann:
        return None, "not enough price history"
    tests = np.array_split(np.arange(min_train, len(idx)), rc["walk_forward_folds"])
    oos_gross, oos_net, oos_pos, folds, train_sharpes = [], [], [], [], []
    chosen = None
    for seg in tests:
        train_end, t0, t1 = idx[seg[0] - 1], idx[seg[0]], idx[seg[-1]]
        best, best_sr, best_series = None, -np.inf, None
        for p in fam.params():
            pos, ret = fam.fn(data, p, rc["allow_short"], train_end=train_end)
            pos, ret = pos.loc[:t1], ret.loc[:t1]
            g, n, held = strategy_returns(pos, ret, cost)
            sr = sharpe(n.loc[:train_end], ann)  # parameters are chosen on the training window only
            train_sharpes.append(sr / np.sqrt(ann))
            if sr > best_sr:
                best, best_sr, best_series = p, sr, (g, n, held, ret)
        g, n, held, ret = best_series
        oos_gross.append(g.loc[t0:t1]); oos_net.append(n.loc[t0:t1]); oos_pos.append((held.loc[t0:t1], ret.loc[t0:t1]))
        folds.append({"test_from": str(t0.date()), "test_to": str(t1.date()), "params": best,
                      "oos_gross_sharpe": round(sharpe(g.loc[t0:t1], ann), 3)})
        chosen = best
    G, N = pd.concat(oos_gross), pd.concat(oos_net)
    P = pd.concat([x[0] for x in oos_pos]); R = pd.concat([x[1] for x in oos_pos])
    return {"ann": ann, "cost": cost, "gross": G, "net": N, "pos": P, "ret": R, "folds": folds,
            "params": chosen, "train_sharpes": train_sharpes}, None


def _curve(net, points=150):
    """Down-sampled cumulative out-of-sample net return, for charts."""
    cum = (1 + net).cumprod() - 1
    step = max(1, len(cum) // points)
    s = cum.iloc[::step]
    if s.index[-1] != cum.index[-1]:
        s = pd.concat([s, cum.iloc[-1:]])
    return [[str(d.date()), round(float(v), 4)] for d, v in s.items()]


def run_research(cfg, loader=None, log=print):
    loader = loader or (lambda s: get_prices(cfg, s))
    rc = cfg["research"]
    stress = cfg["costs"]["stress_multiplier"]
    cache, results, errors = {}, [], []

    def safe(s):
        if s not in cache:
            try:
                log(f"Loading prices for {s}")
                cache[s] = loader(s)
            except Exception as e:
                cache[s] = e
        return cache[s]

    wf = {}
    for cid, fam, data, symbols in build_candidates(cfg, safe):
        parts = list(data.values()) if isinstance(data, dict) and "a" in data else [data]
        bad = [d for d in parts if isinstance(d, Exception)]
        if bad:
            errors.append({"id": cid, "reason": f"could not load prices: {bad[0]}"}); continue
        log(f"Walk-forward test: {cid}")
        try:
            out, why = walk_forward(fam, data, symbols, cfg)
        except Exception as e:  # one bad symbol should not stop the whole run
            out, why = None, f"error: {e}"
        if out is None:
            errors.append({"id": cid, "reason": why}); continue
        wf[cid] = (fam, symbols, out)

    # Parameters are chosen inside the walk-forward training windows, so the out-of-sample results are
    # not contaminated by the parameter search. The remaining multiple-testing problem comes from how many
    # candidates were tested at once: DSR trials = number of candidates, variance = spread of their OOS Sharpes.
    n_trials = sum(len(fam.params()) for fam, _, _ in wf.values())
    n_cand = len(wf)
    oos_sr = [float(o["gross"].mean() / o["gross"].std(ddof=1)) if o["gross"].std(ddof=1) > 0 else 0.0
              for _, _, o in wf.values()]
    sr_var = float(np.var(oos_sr)) if len(oos_sr) > 1 else 1e-4
    log(f"Luck test: {rc['permutations']} shuffles for each of {n_cand} candidates")
    perm = {cid: block_permutation_pvalue(o["pos"].values, o["ret"].values, o["ann"], rc["permutations"])[1]
            for cid, (_, _, o) in wf.items()}
    # Benjamini-Hochberg: cap the share of passing strategies that are just luck
    ranked = sorted(perm.items(), key=lambda kv: kv[1])
    bh_pass, m = set(), len(ranked)
    for i, (cid, pv) in enumerate(ranked, 1):
        if pv <= rc["gate_fdr_q"] * i / m:
            bh_pass = {c for c, _ in ranked[:i]}

    for cid, (fam, symbols, o) in wf.items():
        ann = o["ann"]
        gross_sr = sharpe(o["gross"], ann)
        hit = float(np.mean([f["oos_gross_sharpe"] > 0 for f in o["folds"]]))
        g1 = gross_sr >= rc["gate_oos_sharpe"] and hit >= rc["gate_fold_hit_ratio"]
        p_perm = perm[cid]
        dsr = deflated_sharpe(o["gross"].values, n_cand, sr_var)
        g2 = cid in bh_pass and dsr >= rc["gate_dsr"]
        net_sr = sharpe(o["net"], ann)
        stressed = o["gross"] - (o["gross"] - o["net"]) * stress
        stress_sr = sharpe(stressed, ann)
        g3 = net_sr >= rc["gate_net_sharpe"] and stress_sr > 0
        status = "APPROVED" if (g1 and g2 and g3) else "REJECTED"
        failed = [n for n, ok in zip(GATES, (g1, g2, g3)) if not ok]
        extra = {}
        if fam.kind == "pair":
            a, b = symbols
            la, lb = np.log(cache[a]["close"]), np.log(cache[b]["close"])
            j = la.index.intersection(lb.index)
            beta, _ = hedge_ratio(la.loc[j], lb.loc[j])
            extra = {"beta": beta, "adf_p": adf_pvalue(la.loc[j] - beta * lb.loc[j])}
        in_pos = o["net"][o["pos"] != 0] * np.sign(o["pos"][o["pos"] != 0])
        net = o["net"]
        years = len(net) / ann
        total = float((1 + net).prod() - 1)
        dd = float(((1 + net).cumprod() / (1 + net).cumprod().cummax() - 1).min())
        results.append({
            "id": cid, "family": fam.key, "family_name": fam.name, "source": fam.source, "symbols": symbols,
            "status": status, "failed_gates": failed, "gates": {"oos": g1, "luck": g2, "costs": g3},
            "params": o["params"], **extra,
            "oos_from": o["folds"][0]["test_from"], "oos_to": o["folds"][-1]["test_to"],
            "oos_gross_sharpe": round(gross_sr, 3), "fold_hit_ratio": round(hit, 2),
            "perm_p": round(p_perm, 4), "deflated_sharpe_prob": round(dsr, 3),
            "oos_net_sharpe": round(net_sr, 3), "stress_cost_sharpe": round(stress_sr, 3),
            "oos_net_total_return": round(total, 4),
            "oos_net_cagr": round(float((1 + total) ** (1 / years) - 1), 4) if years > 0 and total > -1 else None,
            "oos_max_drawdown": round(dd, 4),
            "time_in_market": round(float((o["pos"] != 0).mean()), 3),
            "folds": o["folds"], "oos_curve": _curve(net),
            # used by "today": out-of-sample, in-position daily net returns signed by direction (Monte Carlo pool)
            "oos_inpos_returns": [round(float(x), 6) for x in in_pos.values],
        })

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run = {"run_at": datetime.now().isoformat(timespec="seconds"), "n_candidates": len(results),
           "n_param_trials": n_trials, "skipped": errors, "results": results,
           "gates_config": {k: rc[k] for k in rc if k.startswith("gate_")} | {"stress_multiplier": stress}}
    write_json(cfg["_home"] / "runs" / f"research-{stamp}.json", run)
    write_json(cfg["_home"] / "approved.json",
               {"run_at": run["run_at"], "strategies": [r for r in results if r["status"] == "APPROVED"]})
    ok = sum(r["status"] == "APPROVED" for r in results)
    log(f"Done: {ok} approved, {len(results) - ok} rejected, {len(errors)} skipped")
    return run
