# Journey: the captain's log, commissions, officers, stories, ornaments and town crises

Rules and data: [captain's log](../../../../docs/captains-log.md), [ship's company](../../../../docs/ships-company.md),
[stories](../../../../docs/stories.md). One window (test id `captain-log`) holds all four: **L** opens it,
**P** opens it on the Wardroom. Its tabs include Goals, Commissions, Discoveries, Honours, Wardroom, Stories and Ship.

**Run:**

- `$S/run.sh journeys journeys-log` (2 tests, desktop and phone): the first goal on screen, the book, a goal reached.
- `$S/run.sh journeys journeys-commissions` (3 tests: a first commission on desktop and phone, and crisis news beside it on a phone held sideways): a paper from the board in Venice, its mark on the
  chart, the decision in Marghera, the silver, a title and a trait, each after a reload. The page's clock is set to a day
  whose short hop carries letters to Marghera, and **Start solo here** saves the sail.
  [Commissions](../../../../docs/commissions.md)
- `GAME=1 RELOAD=1 SHOT=captain-company $S/lab-eval.sh 'quality=low' "$(cat $S/evals/captain-company.js)"`:
  a story, an officer and an ornament. Only the story has a journey, and that one needs the [online build](backend-movement.md#online-build-journeys):
  `make journeys-online E2E_ARGS="-g 'register, confirm'"`.
- `GAME=1 SHOT=town-crisis $S/lab-eval.sh 'quality=low' "$(cat $S/evals/town-crisis.js)"`: [a town in trouble](#a-town-in-trouble).
  No journey covers it.
- `$S/unit.sh logRules captainLog companyRules company.test storyRules useStories outlook turnOut`
- PHPUnit on [your own stack](backend-movement.md#own-stack-with-port-overrides):
  `--filter 'CaptainLogTest|LogParityTest|CompanyTest|CompanyParityTest|StoryTest|StoryParityTest'`
- `node tools/economy/company-balance.mjs` after a change to `officers.json` (what officers earn and cost three captains).

## The log

The journey sets the page's clock to 21 June 2026, 13:30 UTC, so the wind is abeam at the berth.

| Action | Expected |
| --- | --- |
| Fresh start | The goal on screen (`quest-tracker`) reads "Slip the Moorings". |
| **L**, or **Captain's log** on a phone | Rank "Deckhand". Goal `first-sail` says "On the tracker". Discoveries opens on `italian-adriatic`. Escape closes the book. |
| Raise sail twice | `log-moment` names "Slip the Moorings"; the tracker moves on to "A Rope Ashore". |
| Reload | The tracker still reads "A Rope Ashore". |

## A story, an officer and an ornament

The first load of `captain-company.js` saves a log worth 40 renown (Able Seaman, one berth) and story
seed 7. After the reload it plays the solo game through its own buttons:

| Action | Expected in the printed result |
| --- | --- |
| Dock at Venice, answer whoever waits on the quay (`.meet[data-testid="story-call"]`; Venice itself also offers a look, class `sight`) and take the first open choice (`[data-choice]`) | `story`: the title, what is asked, each choice with its **You pay** and **It brings** lines, the saved decision, the change to the purse and the **What changed** list (`story-changes`). The purse and the list agree. |
| **Tavern**, then **Hear the terms** beside the officer (`tavern-officers`) | `tavern` lists Zanetta Briati; the log opens on the Wardroom with `rank` "Able Seaman" |
| Sign on (`[data-hire]`) | `aboard` "At work", `fee` 2500 (25.00 silver), `crew` holds the officer |
| **Ship** tab, **figurehead-scroll** | `dress` is `1.0.0.0.0.0`. The scroll is free. |

Solo saves: `maestrale.captain.log.v1`, `maestrale.captain.company.v1`, `maestrale.captain.story.v1`,
and the tracked goal in `maestrale.captain.log.goal.v2.solo` (`….v2.<captain id>` online; the old `v1` key is only read). Online the server decides; the page keeps only
a copy of the log it last read, in `maestrale.captain.log.server.v1.<id>`.

Online, a story's choices stay disabled until the latest standing arrives. If it does not, the window says that standing "may
move by less than shown here" and opens them. When the answer to a choice is lost, the other choices read "You already
chose…" and pressing the same one again brings the first receipt. The online journey checks both.

To look at ornaments on a hull, add `dress=2.3.1.3.2.7` to a [`?shot=1`](visual-review.md) address.
By eye: the officers' portraits, the story drawings and the carvings at close zoom.

## A town in trouble

Rules: [town crises](../../../../docs/town-crises.md). One town at a time, every five days, by the UTC clock. Solo and
as a guest the page works it out itself, so `town-crisis.js` moves `Date.now` into the next crisis and
through three of its stages:

| Stage | Expected in the printed result |
| --- | --- |
| `warning`, 12 h | "Fever soon": load grain or salted fish elsewhere; sales do not count yet |
| `peak`, 48 h | "Fever outbreak": 0 of 120 units, 25% more for food, 10 units earn the saffron pennant |
| `worse`, 24 h | "Hunger after fever": no food for sale, the town's own goods cost 10% more |

Each stage gives its `ribbon`, the `mark` on the chart (`crisis-mark`), the `slip` on the town's chart card
(`crisis-call`) and the `board` behind **Details**. The fourth stage, "Fever cleared", needs 120 units sold.
The eval does not sell; `unit.sh crisisRules crisisWords` covers the goal, the prices and the words, and pins the schedule that
PHP shares (`crisis-parity.json`). Server: `--filter 'CrisisTest|Crisis.ScheduleTest'`.
`MARKET_EVENTS=0` switches crises off online. By eye: the dressed quay (`crisisQuay.ts`) in each stage.
