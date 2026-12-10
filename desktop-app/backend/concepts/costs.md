# Trading costs: gate 3

Every trade pays fees and slippage. Defaults, one-way: stocks/ETFs 1 bp fee + 2 bp slippage; crypto 10 bp + 5 bp (1 bp = 0.01%). Change them in Settings.

**Gate 3** requires the out-of-sample Sharpe after costs to still reach the threshold, and the Sharpe to stay above 0 with costs doubled.

Many strategies that trade often look great in a backtest and die at this gate.
