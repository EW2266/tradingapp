"""Demo market: synthetic prices, one with a real momentum edge built in.
Used to show the whole workflow without internet and to check that the pipeline finds a
true edge and rejects pure noise. This is NOT market data."""
from functools import lru_cache

from .data import synthetic_prices

PLANTED = {
    "NOISE_A": dict(seed=1),
    "NOISE_B": dict(seed=2),
    "NOISE_C": dict(seed=3, drift=0.0006),
    "EDGE_MOM": dict(seed=5, planted_momentum=0.08),
}


def planted_config(cfg):
    cfg = dict(cfg)
    cfg["universe"] = {"stocks_etfs": list(PLANTED), "crypto": [], "pairs": []}
    return cfg


@lru_cache(maxsize=None)
def _cached(symbol):
    return synthetic_prices(**PLANTED[symbol])


def planted_loader(symbol):
    if symbol not in PLANTED:
        raise KeyError(f"{symbol} is not in the demo market")
    return _cached(symbol).copy()
