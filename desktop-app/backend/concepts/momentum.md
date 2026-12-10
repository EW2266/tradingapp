# Time-series momentum

Simple rule: if the price is up over the last N days, hold it; if it's down, stay out (or go short, if shorting is allowed). N is picked from 20, 60, 120 or 250 days by walk-forward on the training data.

The idea is that trends have inertia. In choppy, sideways markets it gets whipsawed over and over, which is why it has to pass the three gates.

Source: lecture 1 of 18.S096 lists momentum as a family of systematic strategies; the exact rule is a common industry version, not from the course.
