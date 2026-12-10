import json
import os
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
TRADING_DAYS = 252
CRYPTO_DAYS = 365


def default_home():
    return Path(os.environ.get("PAPER_TRADER_HOME") or os.path.expanduser("~/.paper-trader"))


def load_config(path=None, home=None):
    """Load the default config, then apply the user's overrides saved in <home>/config.yaml."""
    with open(Path(path) if path else ROOT / "config.yaml", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    home = Path(home) if home else default_home()
    override = home / "config.yaml"
    if override.exists():
        with open(override, encoding="utf-8") as f:
            deep_update(cfg, yaml.safe_load(f) or {})
    cfg["_home"] = home
    ensure_dirs(home)
    return cfg


def ensure_dirs(home):
    for sub in ("cache", "runs", "tickets"):
        (Path(home) / sub).mkdir(parents=True, exist_ok=True)


def deep_update(base, extra):
    for k, v in extra.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            deep_update(base[k], v)
        else:
            base[k] = v
    return base


def is_crypto(symbol):
    return "/" in symbol


def ann_factor(symbol):
    return CRYPTO_DAYS if is_crypto(symbol) else TRADING_DAYS


def cost_rate(cfg, symbol):
    c = cfg["costs"]
    if is_crypto(symbol):
        return (c["crypto_fee_bps"] + c["crypto_slippage_bps"]) / 1e4
    return (c["stock_fee_bps"] + c["stock_slippage_bps"]) / 1e4


def read_json(path, default):
    path = Path(path)
    if not path.exists():
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2, default=str)
    tmp.replace(path)
