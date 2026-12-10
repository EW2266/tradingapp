# Monte Carlo: rehearse a trade 10,000 times

A trade only happens once, but we can rehearse it many times. Take the strategy's past out-of-sample daily returns while it was in a position, draw from them at random to build a 5-day path, and do this 10,000 times.

Each path exits at the stop if it touches it; otherwise it's valued at day 5's close, minus costs for getting in and out.

What you get: the chance of winning, the average win, the average loss, and the worst 5% outcome. These feed the Kelly sizing.

Caveat: the pool only comes from history. If the market changes character, these numbers stop being accurate.

Source: 18.S096 lecture 7 (VaR) introduces Monte Carlo simulation; here the same idea is applied to a single trade.
