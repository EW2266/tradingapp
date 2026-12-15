# Paper Trader

Research simple trading strategies honestly and paper-trade the ones that survive. **Paper only:** nothing here
connects to a broker or can spend real money. Backtests are history, not promises.

| Folder | What it is |
|---|---|
| [`android-app/`](android-app/) | The Android app. Everything runs on the phone: research, daily tickets, the paper ledger and an AI assistant that uses your own API key. |
| [`desktop-app/`](desktop-app/) | The original desktop/web version (Python + React), run with Docker or `run.sh`. |

## Install the Android app

1. Open the [latest release](../../releases/tag/latest) on your phone and download **PaperTrader.apk**.
2. Open it. Android will ask you to allow installs from your browser or Files app; allow it once.
3. Updates: each push to `main` builds a new APK into the same release. Install it over the old one; your data stays.

Then: start in **Demo**, tap *Run research*, then *Check today's signals*, and approve the ticket.
Add an AI key in **Settings → AI assistant** (Gemini, DeepSeek, OpenAI, Claude, or any OpenAI-compatible service).

## How it works

Four textbook strategies (time-series momentum, mean reversion, channel breakout, cointegrated pairs) are tested on
every symbol. A strategy is approved only if it passes walk-forward out-of-sample testing, a luck test
(permutation test with Benjamini-Hochberg correction plus deflated Sharpe) and a cost test. Approved strategies with a
signal today get a ticket sized by a GARCH(1,1) stop, a Monte Carlo rehearsal, quarter-Kelly, and a VaR check against
your limits. You approve each ticket by typing **yes**.

The Android engine is a JavaScript port of the Python engine. `npm test` in `android-app/` runs both on the same
prices and checks they agree (backtest results, approvals, GARCH stop, VaR, ADF, and the ticket itself).

## Skills and tech

The core research methods come from [mit-trader-skill](https://github.com/Allencake/mit-trader-skill) (see [Credits](#credits)). This project translated and extended them, then added the web and Android apps, the JavaScript port, the parity tests and the CI.

**Quantitative finance and statistics**
- Backtesting with walk-forward out-of-sample validation, so strategies are never judged on the data they were fit to
- Multiple-testing control: permutation tests, Benjamini-Hochberg false-discovery correction and the deflated Sharpe ratio
- Volatility modelling with GARCH(1,1), and cointegration testing (ADF) for pairs trading
- Risk management: Monte Carlo trade rehearsal, fractional (quarter) Kelly sizing, Value-at-Risk limits and transaction-cost modelling
- Strategy design: time-series momentum, mean reversion, channel breakout and statistical-arbitrage pairs

**Python backend (desktop app)**
- NumPy, pandas, SciPy and `arch` for the research engine
- FastAPI and Uvicorn for the web API, which serves the React UI and runs long jobs in background threads
- Free market data with no API keys: yfinance for stocks and ETFs, and ccxt for crypto OHLCV, with a local cache

**Frontend and mobile**
- React 18 and Vite, with hand-built SVG charts and an in-app "Learn" section that renders Markdown concept notes
- Capacitor 8 wraps the web app as a native Android APK
- An offline-first design: the whole engine is ported to JavaScript, runs on the phone and keeps data in IndexedDB
- An AI assistant that works with several providers (Gemini, DeepSeek, OpenAI, Claude via the Anthropic SDK, or any OpenAI-compatible API); each user brings their own key, and it stays on the device

**Engineering practice**
- Cross-language parity tests (Node's test runner) check that the JavaScript port matches the Python engine on the same prices
- GitHub Actions CI runs the tests, builds the APK and publishes it as a rolling release
- Docker multi-stage build for the desktop app, plus `run.sh` / `run.bat` launchers

## Credits

Core methods adapted from [mit-trader-skill](https://github.com/Allencake/mit-trader-skill) © 2026 Allencake,
MIT License (see `desktop-app/LICENSE-mit-trader-skill`), based on MIT OpenCourseWare 18.S096 (Fall 2013).
Not affiliated with MIT. Educational tool, not investment advice.
