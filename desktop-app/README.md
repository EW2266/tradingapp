# Paper Trader

A web app for researching simple trading strategies honestly and paper-trading the ones that survive.
It is an English, point-and-click version of the Chinese-language
[mit-trader-skill](https://github.com/Allencake/mit-trader-skill), whose Python core it reuses under the MIT License.

**Paper only.** No real broker is connected and nothing here can spend real money. Backtest numbers are
history, not promised returns. Simple strategies like these rarely beat the market after costs, and the
app is built to tell you so instead of hiding it.

## Start it

**With Docker** (easiest):

```bash
docker compose up --build
```

**Without Docker** (Python 3.10+):

```bash
./run.sh          # macOS / Linux
run.bat           # Windows
```

Then open <http://localhost:8000>. Your data (ledger, tickets, research runs, price cache) lives in `./data`
with Docker, or `~/.paper-trader` otherwise.

## How to use it

1. **Start in *Demo market*** (top right). It uses made-up prices for four fake tickers; one has a real
   momentum edge planted in it. Click *Run research*: the edge should pass and the noise should fail.
   Then *Check today*, approve the ticket, and watch the dashboard. This takes about a minute.
2. **Switch to *Real market data*.** Pick your symbols in *Settings*, then *Run research*. The first run
   downloads ~10 years of daily prices per symbol (Yahoo Finance for stocks/ETFs, OKX for crypto; no keys)
   and takes a few minutes. Expect few or no strategies to pass. That's normal.
3. **Daily, after the close:** *Check today*. For each approved strategy with a signal, you get a ticket with
   the size, a stop-loss and the reasoning. Open positions whose signal has switched off get an exit ticket.
   You type **yes** to fill a ticket on the paper ledger, or reject it.

Each data source has its own separate paper account.

## What happens under the hood

| Step | What it does | Course source (MIT OCW 18.S096) |
|---|---|---|
| Strategies | Time-series momentum, mean reversion, channel breakout, cointegrated pairs | Lectures 1, 8, 12 |
| Gate 1: out-of-sample | Walk-forward: pick parameters on past data, grade on 5 unseen stretches | – |
| Gate 2: luck | 2,000-shuffle permutation test with Benjamini-Hochberg correction, plus deflated Sharpe | – |
| Gate 3: costs | Still profitable after fees and slippage, and with costs doubled | – |
| Stop-loss | GARCH(1,1) volatility forecast, 2σ over the holding period | Lecture 9 |
| Size | Monte Carlo of 10,000 trades → quarter Kelly → capped by your limits | Lecture 7 |
| Risk check | Historical and parametric 1-day portfolio VaR vs your limit; daily loss limit | Lecture 7 |

The *Learn* tab explains each idea in plain English. All thresholds are editable in *Settings*.

**What I added on top of the original:** web UI, English throughout, a demo/real data switch with separate
accounts, exit tickets when a signal switches off, manual close, out-of-sample return/drawdown stats and
charts, an editable settings page, and a broker interface so a real broker can be added later.

## Connecting a real broker (later, carefully)

All fills go through `backend/trader/broker.py`. Today it only has `PaperBroker`. To go further:

1. Paper-trade here for a few months and compare the results with what the backtest promised.
2. Write a broker class with the same `execute()` method that sends orders to a broker API, for example
   Alpaca (has a free paper account and a simple API) or Interactive Brokers.
3. Point it at the broker's **paper** account first. Only switch to live money once you trust it, with small size.

## Project layout

```
backend/
  app.py              FastAPI server (API + serves the built UI)
  trader/             research, today, ledger, broker, strategies, stats, data
  concepts/           plain-English explanations shown in the Learn tab
  config.yaml         defaults (Settings saves overrides to your data folder)
  tests/              end-to-end tests on synthetic data:  pytest backend/tests
  static/             the built UI
frontend/             React + Vite source.  npm install && npm run dev  (expects the API on :8000)
```

## Credits and license

Core research code adapted from [mit-trader-skill](https://github.com/Allencake/mit-trader-skill)
© 2026 Allencake, MIT License (see `LICENSE-mit-trader-skill`). Methods follow MIT OpenCourseWare 18.S096,
*Topics in Mathematics with Applications in Finance* (Fall 2013). Not affiliated with or endorsed by MIT.
Educational tool, not investment advice.
