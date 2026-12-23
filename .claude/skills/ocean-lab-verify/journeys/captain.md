# Journey: the captain's log, officers, stories and ornaments

Rules and data: [captain's log](../../../../docs/captains-log.md), [ship's company](../../../../docs/ships-company.md),
[stories](../../../../docs/stories.md). One window (test id `captain-log`) holds all four: **L** opens it,
**P** opens it on the Wardroom. Its tabs include Goals, Discoveries, Honours, Wardroom, Stories and Ship.

**Run:**

- `$S/run.sh journeys journeys-log` (2 tests, desktop and phone): the first goal on screen, the book, a goal reached.
- `GAME=1 RELOAD=1 SHOT=captain-company $S/lab-eval.sh 'quality=low' "$(cat $S/evals/captain-company.js)"`:
  a story, an officer and an ornament. No journey covers these three.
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
and the tracked goal in `maestrale.captain.log.goal.v1`. Online the server decides; the page keeps only
a copy of the log it last read, in `maestrale.captain.log.server.v1.<id>`.

To look at ornaments on a hull, add `dress=2.3.1.3.2.7` to a [`?shot=1`](visual-review.md) address.
By eye: the officers' portraits, the story drawings and the carvings at close zoom.
