# Cointegration and pairs trading

Two stocks can each wander randomly, but if some combination of them (A minus β times B) keeps coming back to a center, they're called cointegrated. Pairs trading means: when the gap stretches too wide, buy the cheap one and sell the expensive one, then wait for the gap to close.

How this app does it:

1. On training data only, regress log(A) on log(B) to get the hedge ratio β (the first step of the Engle-Granger method).
2. Spread = log(A) − β·log(B). Measure how many standard deviations it is from its recent average (the z-score).
3. z below −k: buy A, sell B. Above +k: the reverse. Close when z returns to 0.
4. Research also reports an ADF test p-value, which checks whether the spread really is stationary (lower is better).

A pair is always one long and one short leg, so it only runs in the paper ledger.

Source: 18.S096 lecture 12, Time Series Analysis III (cointegration).
