# Town crises

A town in trouble that every captain sees at the same time, helps with or ignores, and whose end is
the same for everybody. One kind is built, the outbreak of fever. The rules are data
(`shared/data/economy/crises.json`), so another kind is a new entry, its words and its look.

## The rules

- One crisis every five days, in one regional port drawn from a list. The town, the kind and the hours are
  worked out from the UTC time and the server's private market seed (`App\Crisis\Schedule`), as the Kraken's
  waters are. There is no cron job and no daemon.
- Four stages, counted in the market's half hours:

  | Stage | Lasts | What a player meets |
  | --- | --- | --- |
  | Warning | 12 h | The town stops selling the needed goods. It does not pay more yet. |
  | Fever | 48 h | The town pays 25% more for the needed goods and sells none. Sales of them count. |
  | Better, goal reached | until the end of the cycle's crisis | The town sells the needed goods again, and its own goods cost 10% less. Starts at the next half hour after the goal is reached. |
  | Worse, goal missed | 24 h | The town still sells none of the needed goods, and its own goods cost 10% more. |

  Then 36 quiet hours.
- The needed goods are grain and salted fish. **Help is an ordinary sale** of them in that town while the fever
  hours last: no promise, no separate payment, no button that only gives.
- The goal is shared: 120 units for each four captains seen in the last week, at least 120 and at most 1,200.
  It is fixed once for each crisis.
- A fleet (an account) that sold 10 units or more gets the saffron pennant, once in its life for a captain,
  and an entry in the log. No silver beyond the market price.
- Ignoring it costs a captain nothing: no standing, no silver, no greeting.
