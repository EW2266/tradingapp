# GARCH(1,1): how much will it wobble tomorrow?

Market volatility comes in clusters: after a wild day, the next day is often wild too. GARCH(1,1) predicts tomorrow's volatility from three things: a long-run average level, yesterday's surprise move, and yesterday's volatility itself.

    tomorrow's variance = ω + α × (yesterday's return)² + β × yesterday's variance

How this app uses it: fit GARCH(1,1) on about the last 1,000 daily returns to get tomorrow's daily volatility σ. Then

    stop distance = k × σ × √(holding days)    (default k = 2, holding 5 days)

The one goal: put the stop where normal wobbling won't reach it, so you only get stopped out when the trade has really gone wrong.

Source: 18.S096 lecture 9, Volatility Modeling. Code uses Python's `arch` library.
