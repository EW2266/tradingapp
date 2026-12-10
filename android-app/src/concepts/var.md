# VaR: roughly how much could the worst day cost?

Value at Risk answers: on 99% of days, what is the most you'd lose in one day? The remaining 1% of days are worse, so it's a warning line, not a guarantee.

This app computes it two ways and compares the larger one to your limit:

1. **Historical:** replay your current positions (plus the new ticket) over the last 500 trading days and take the 1st-percentile worst day.
2. **Parametric:** assume returns are roughly normal, compute the portfolio's volatility from the covariance matrix, and multiply by the 99% factor.

If it's over your `max_portfolio_var_pct` limit, the new ticket is scaled down. If it's still over when tiny, no ticket.

Source: 18.S096 lecture 7, Value At Risk (VaR) Models (historical and Monte Carlo simulation).
