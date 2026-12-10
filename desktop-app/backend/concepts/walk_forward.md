# Walk-forward: an exam on years it has never seen

The most common backtest trap: using the same data to pick the parameters and to grade the result. Of course it looks good.

Walk-forward works like this:

1. Use the first few years (at least 3 by default) as training data and pick the parameters there.
2. Run those parameters on the next stretch of data, which the strategy has never seen.
3. Grow the training window forward, pick again, run again. 5 segments in total.
4. Stitch the 5 unseen segments together and grade that.

**Gate 1** requires the stitched out-of-sample Sharpe to reach the threshold, and at least 60% of the segments to be positive.

Source: a general backtesting method, not from a specific 18.S096 lecture.
