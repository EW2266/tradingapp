# Luck test: skill or a lucky streak?

Test dozens of strategies at once and a few will look great by pure luck. **Gate 2** has two parts, and both must pass:

1. **Permutation test.** Shuffle the strategy's holding periods (in 20-day blocks) against the real prices, 2,000 times. The real result must clearly beat these "random buy and sell" results. Then the p-values of all candidates get a Benjamini-Hochberg correction, which caps the share of lucky strategies among those that pass (10% by default).
2. **Deflated Sharpe.** Given how many candidates were tested and how spread out their Sharpes are, it estimates the probability that this Sharpe is not just the luckiest of the bunch. It must be ≥ 95% by default.

Sources: Benjamini & Hochberg (1995); Bailey & López de Prado (2014), "The Deflated Sharpe Ratio". Not part of the 18.S096 course.
