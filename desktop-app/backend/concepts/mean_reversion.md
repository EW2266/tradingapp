# Mean reversion

Buy when the price is far below its recent average (k standard deviations below), sell when it returns to the average. The window and k are picked by walk-forward on the training data.

It bets that stretches snap back. In a strong one-way trend it suffers.

Source: 18.S096 lecture 8, Time Series Analysis I (stationarity and autoregressive models, the math behind mean reversion); the specific rule is a common version.
