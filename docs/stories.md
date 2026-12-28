# Stories

Things that happen to a captain, decisions that stay made, and places worth the detour. A drifting boat, a rival's sealed offer, a light that should be dark. Stories work alone and on the shared sea with the same rules, and an existing captain may begin at once.

- **Encounters.** 17 situations can turn up, nine at sea and eight on a quay. Each has two to four choices, and [each says what it costs](#what-a-page-says). What it brings is told once it is done. Many bring somebody back days later. They touch one captain only, and the page says so.
- **Three arcs** of five steps start in a town and end one of two ways: _The Night of Covered Lamps_ (Barcelona), _The Island That Came to Look_ (Palermo) and _The Paper Island_ (Rhodes).
- **Sights.** All 70 places of note and 32 landmarks have something to say to a ship that stops. Eleven coasts reward a captain who has stopped at every one.
- **The ship.** Stories and coasts leave figureheads, sail emblems, lantern glass, hull trim, pennants and names. They are worn, never sold.

Nothing interrupts. An offer at sea is [something to see on the water](quest-presence.md#at-sea) and one line beside the helm. On the quay it is [somebody standing there](quest-presence.md#in-town), with a card beside the harbour notes. Neither appears during a fight, a chase or a berthing. Opening one at sea heaves the ship to.

## Data

Text is data, in [`shared/data/captain/stories/`](../shared/data/captain/stories):

| File | Holds |
| --- | --- |
| `sea.json`, `quay.json` | Encounters: when they fit, the words, the choices, what each end does |
| `arcs.json` | The three arcs and their steps |
| `finds.json` | What each sight says, and the coast sets |
| `ornaments.json` | What a ship can wear, by slot. A `code` is what travels: never reuse one |
| `rules.json` | Distances, waits, the standing cap and the budget |

An encounter marked `pool` turns up by itself where its `when` allows. Any other is reached from a choice. A choice may ask a price (`pays`), a good aboard, an earlier choice or an officer (`needs`). A choice that needs an [officer](ships-company.md) is shown either way, and says who is missing or waiting to be paid. No tale needs one: every page keeps at least two choices without, and every ending can be reached alone. Eight sights name an officer and a town where they drink. Its `ends` are drawn by weight. An end can pay, move the fleet's standing, change how a town greets the captain, give an ornament, and name the encounter that follows: where, after how many hours, and what happens when nobody comes.

[`storyRules.test.ts`](../frontend/apps/ocean-lab/src/atlas/story/storyRules.test.ts) walks every branch of every encounter to its end. It refuses an unknown name, a dead end, an ornament nobody can earn, and a sum above the budget.

## What a page says

A captain should know who asks for what, why it matters, and what each answer takes. Every page therefore has the same parts in the same order. It names no gain before the choice, only which fleets will like it and that the outcome is uncertain where it is ([the reward](quest-presence.md#the-reward)).

| Part | Says | Comes from |
| --- | --- | --- |
| **A personal matter** | [How far it reaches](quest-presence.md#how-far-it-reaches) | Worked out |
| Title, `who`, `ask` | What it is, who stands there and what they want | Written |
| **The story so far** | In an arc: what happened in each earlier part, as this captain chose it | The `brief` of each end |
| `text` | What happened before. The first paragraph is open, on a wide screen all of it. **Read the rest** opens the others. | Written |
| **What is at stake** (`matters`) | What the people in it stand to lose | Written |
| Each choice | Its name, and in one sentence what it means for the people in the story (`stake`) | Written |
| **It costs**, **Later**, **Then** | The price, a promise with its place, deadline and the cost of being late, and how long no other story comes | Worked out |
| **Standing** | Which fleets the choice pleases and which it annoys, without a number. A gain with one side is a loss to a captain of the other. | Worked out |
| **Outcome uncertain** | That it may fall more than one way, and what is lost if it goes badly | Worked out |
| Why a choice is closed | "You are short of 2 olive oil", "You have no surgeon aboard." | Worked out, or `needs.missing` |
| **How far it reaches**, **If you decide later** | That no town and no other player is affected; how long they wait, and what a late promise costs | Worked out |
| After the choice | What happened (`brief` of the end), **What it brought you**, **What it cost you** and where to find each, and what comes next (`then.task`) | Both |

[`outlook.ts`](../frontend/apps/ocean-lab/src/atlas/story/outlook.ts) works out every number and time from the same data that decides them, so a page cannot promise what the rules do not do. The list after the choice comes from the settled answer. The Stories page of the log lists open promises first, and keeps each choice with what it brought.

How to write one:

- Titles, asks and choices use common words. Give a title that says what happens, not a riddle.
- `ask` has at most 120 characters, `matters` 150 and `stake` 90, in sentences of at most 19 words. A test refuses more.
- `matters` says what is at stake for the people in the story, not for the captain. It must hold for every choice.
- Write no number, price, chance or reward by hand. Do say what may be lost.
- `ask`, `matters`, `label`, `stake` and `task` never say or hint that a choice pays or gives something. Pay for work, thanks in coin and a gift to come are all told afterwards. The one exception: where taking the money is the moral choice, such as a bribe or a purse for silence, the offer may be named. Never name its amount, and never offer it as pay for helping. `pages.test.ts` looks for the words of payment in every such line and holds the short list of bribes that may use them.
- Times are real hours and days, and are called so.

## Rules

One set of pure rules is written twice: [`storyRules.ts`](../frontend/apps/ocean-lab/src/atlas/story/storyRules.ts) and [`StoryRules.php`](../backend/src/Story/StoryRules.php). `parity.json` pins both. After a rule or data change run `UPDATE_PARITY=1 npx vitest run storyRules` in `frontend/`, then PHPUnit `tests/Unit/Story`.

- **One offer at a time**, 25 to 45 minutes apart at sea and 15 to 30 on the quays. It fits the coast, the distance from port and the hour. An encounter that was decided never comes back.
- **No second roll.** Each captain has a random seed that never leaves the server. The offer, its place and the end of every choice are functions of the seed and the encounter, so a reload, a second tab or a retry gives the same answer.
- **At sea** the scene lies 700 to 1,000 m ahead in open water. The page opens it within 200 m, where the ship can see it. The server accepts within 690 m, which leaves room for drift. It is lost after two hours or 9 km.
- **Promises** wait in the captain's threads. A few expire, and then somebody has something to say about it at the next quay.
- **Sights** need a ship at rest within 1,500 m of a landmark or 2,500 m of a place of note, or docked there.
- **Standing** from all stories together stays within ±15 per fleet. The choices of all its captains, in the order they were made, count towards the one limit. The server tells a page when the other captains' choices moved it (`others`), so the preview and the log say what a choice really moves. A page asks again when a story opens, and the choices wait for the answer. When none comes, the page says that standing may not move as it says. If the answer to a choice was lost, that page keeps the other choices barred. The one that was made stays open: the server answers it again with what came of it, and takes nothing twice. Opening the story again asks the server first ([failures](#failures-and-rollback)). The preview and the log leave out the other limit, the fleet's whole standing between −100 and 100, so near it a choice moves less than they say. What the page shows after the choice is what the server settled. The log works out older choices under today's rule, so one made when each captain had their own limit can show less than it moved then. Choices of the same millisecond count from the fewest points to the most.

### The silver budget

Whatever a captain chooses, stories pay at most 150 silver and goods worth 60 at base price, once, over a whole career. The richest path through today's text is 147 silver and 58.90 in goods. Both limits are in `rules.json`, a test finds the richest path, and [`app:economy:audit`](../backend/README.md#ledger-invariants) checks every captain. Sights and ornaments pay nothing.

Each payment is one receipt and ledger lines against `story:<encounter>`. Silver that a choice costs leaves the same way.

## Solo and guests

The story is a key beside the purse, hold and log in the same store. A choice there changes the purse, the hold, the standing and the story in [one save](client.md#solo-saves), as on the server. A guest's stories end with the page.

## Online

The server decides what is offered, whether a choice is allowed, and what it does, from the ship's stored plan and its own clock. [API](api.md#stories).

### What an action costs

Queries counted from the MariaDB query log on 23 December 2026. Bytes are JSON before compression.

| Action | Queries | Bytes in the answer |
| --- | --- | --- |
| Ordinary poll, trade, fishing, repair | 0 added. The roster's existing query reads the ornaments of the ships in it. | 0, and up to 25 for each ship that wears something |
| Docking, or a poll with `look` | 1 locking read added, and 1 update when the offer changed | 0, or about 240 with an offer |
| A choice | 10 or 11 locking reads, 1 read of the other captains when it can move the standing, 4 to 7 writes | about 420 with its receipt |
| Looking at a sight | 5 reads, 1 update | about 180 |
| Changing an ornament | 3 reads, 1 update | about 150 |
| Opening the game | 2 reads, with the log | 23 when unchanged, 5.7 KB with every story and sight done |
| A captain's first opening | 1 insert and 1 read more | |

There is no polling. At sea the page sets `look` on a poll it already sends, once an offer is due and at most every three minutes.

### Storage and locks

`captain_story` has one row per captain: `version`, `seed`, `dress`, and compact JSON for the offer and threads, the choices made, and the sights. Known facts, a town's regard, ornaments and the standing already moved are worked out from the choices and sights, and never stored.

A choice is one transaction. It locks fleet standing first when the choice can move it, then captain, ship, voyage, items, cargo, the story row, and the log last. It writes `action_receipt` like any order, so a repeated `commandId` answers its first receipt.

### Failures and rollback

- A refusal or a lost connection changes nothing. The browser keeps the order number until there is an answer, also over a reload. Once the log shows that the choice was settled, the page sends the same order again, gets the first receipt and tells what it brought. Each story keeps its own order, so a second choice does not lose the first.
- An order that never arrived must not close a story for ever. When the story is opened again and a reading begun at least 15 seconds after the order still shows it undecided, the order is given up and every choice is free. By then the order can no longer arrive.
- Two tabs that choose at once queue on the captain row. The second finds the encounter gone.
- A hold that could not take the largest possible end refuses the choice before the draw, so a refusal never tells the end.
- A lost answer shows as a version gap. The page reads log and stories again. A repeat that fails waits 20 seconds, then twice as long each time, up to five minutes.
- The migration adds one table. The previous release runs on it, but its ledger audit does not know `story` receipts and would report them. `down()` drops choices, sights and ornaments. Silver, goods and standing stay, with their receipts. After a later `up()` a captain starts the stories again, and the audit reports a story that pays a second time.

## On the ship

Six slots: figurehead, sails, lanterns, trim, pennant and name. Six codes such as `2.3.1.3.2.7` say what a ship wears; 0 is the yard's own work. They travel in the roster entry, so every captain in sight sees them.

Nothing here adds a draw call, a texture or a shader program, on any preset. Trim, emblems, pennants and lantern light are uniforms and patterns of the [livery shader](../frontend/packages/ships/src/livery.ts). A figurehead and the name board are one to two and a half thousand triangles that [`carving.ts`](../frontend/packages/ships/src/carving.ts) joins to the close and medium hull meshes. The ornaments load with the first ship in sight that wears one, or in idle time ([`turnOut.ts`](../frontend/apps/ocean-lab/src/atlas/story/turnOut.ts)). The ship joins them to her hull in small steps, one a frame.

Capture shots take `&dress=2.3.1.3.2.7`.

## Drawings

The vignettes ([`storyArt.ts`](../frontend/apps/ocean-lab/src/atlas/story/storyArt.ts)), ornament pictures, sail emblems and carvings are original work written for this game on 23 December 2026. They use no outside image or trace. All names, letters and people in the stories are invented. The towns are real.
