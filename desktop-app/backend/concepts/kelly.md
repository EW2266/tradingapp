# Kelly sizing: how big should one trade be?

Imagine a game: you win with probability p, winning pays b and losing costs a (as fractions of the amount you put in). Kelly answers: what fraction of your account should you put in each time so the account grows fastest in the long run?

    best fraction f* = p / a − (1 − p) / b

- **Zero or negative:** the game loses in the long run. Bet nothing. The app creates no ticket in that case.
- **Large:** full Kelly swings far too much for real people, so the app only uses a quarter of it (`kelly_fraction`), then cuts it further to fit your per-trade limits.

Where p, a and b come from: the Monte Carlo rehearsal of the trade (see that card).

Source: Kelly (1956), "A New Interpretation of Information Rate"; Ed Thorp later applied it to casinos and markets. 18.S096 lecture 25 cites Kelly (1956) when discussing growth-optimal portfolios; the course has no lecture dedicated to Kelly.
