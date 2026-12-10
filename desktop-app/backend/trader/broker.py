"""Where approved tickets are executed.

Only PaperBroker exists: it fills orders in the local simulated ledger. Nothing in this app talks to a
real brokerage. To trade real money later, write a class with the same `execute` method that sends the
legs to a broker API (for example Alpaca or Interactive Brokers), start with the broker's own paper
account, and only then switch it on in get_broker(). See README.md, "Connecting a real broker".
"""
from .ledger import fill


class PaperBroker:
    name = "Paper (simulated ledger)"
    live = False

    def execute(self, cfg, led, legs, note, ticket_id=None, strategy=None):
        """Fill every leg at its reference price plus costs. Returns the fill prices."""
        fills = []
        for lg in legs:
            px = fill(cfg, led, lg["symbol"], lg["qty"], lg["ref_price"], note, ticket_id, lg.get("stop"))
            if strategy and lg["symbol"] in led["positions"]:
                led["positions"][lg["symbol"]]["strategy"] = strategy
            fills.append({"symbol": lg["symbol"], "qty": lg["qty"], "price": round(px, 6)})
        return fills


def get_broker(cfg):
    if cfg.get("mode", "paper") != "paper":
        raise RuntimeError("Only paper mode is supported. No real broker is connected.")
    return PaperBroker()
