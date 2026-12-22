# Chart pins

A captain can pin places on the world chart: a town, a shore site or any point at sea. A pin shows a mark or a good's icon and can carry a short note. Pins are the captain's own notes. They change nothing in the game and no other player sees them.

## Pinning a place

Open the chart with **M**.

- **A town:** press the small pin beside its name. Every screen that names a town has one: the minimap caption, the course, the chart's cards and directory, the market book, hails, gossip, reports and passages. A second press removes the pin.
- **Any point:** tap it on the chart and choose **Pin this place**, or choose **Place pin** and tap. That tap places one pin. Tapping a town's marker pins the town. **Escape** or **Place pin** again cancels.
- **The chart centre:** press **P** while the chart has focus. With a place selected, **P** pins that place.
- **A good at a town:** in a market, press the small pin beside a town. See [pinning from a market](#pinning-from-a-market).

A new pin is selected, so its editor opens in the details box.

## Saving a trade on a phone

In the market, open a good. **Pin here** saves the good at the current market. Under **Sell at**, press **Pin** beside a buyer to save the destination. The button changes to **Pinned** and the order keeps its quantity and selected buyer. Use **Show on chart** in the receipt or open **Chart → Pins** later. Tap a saved buyer to see its port, open its market or set course. Pinning a port does not reveal updated prices.

## Pinning from a market

The market has one small pin button wherever it names a town for a good. One press pins that good on that town; the button turns dark with a brass pin. A second press removes the pin.

| Where | Pins |
| --- | --- |
| Order slip, each row under **Sell at** | the good on that buyer's town |
| Order slip, **Other port…** once a port is chosen | the good on that port |
| Order slip, top right of the heading | the good on the port you are in, for a cheap source or a good buyer |
| Order slip, beside **Show … on the chart** when the port doesn't trade the good, and on the "would pay more" note when selling | the good on the best known buyer's town |
| **Find ports**, each listed town | the chosen product on that town |

- **Tooltip.** Hovering the button, or reaching it with the keyboard, says what a press will do: "Pin Wine at Roses on your chart", or "Pinned on your chart · press to unpin". A pin with a note shows the note there. Touch screens show no tooltip; the button's change of colour and the status line confirm the press.
- **Status line.** The market's receipt says "Pinned Wine at Roses." with **Show on chart**, or "Unpinned Wine at Roses." with **Undo**, which puts the pin back with its note.
- **Nothing else changes.** A press does not choose the buyer, change the quantity or move the keyboard focus.
- **In the ledger.** A lead town that is pinned for that good has a small pin before its name. The ledger rows have no pin button of their own: select the row and use the slip.
- **Pinned ports as destinations.** Choosing **Other port…** with the search box empty lists the ports pinned for that good, nearest first, under "Pinned for …". Ports already listed as buyers are left out.

A pin made here shows the good's icon and has no note. Add one in the chart's pin editor.

## Editing a pin

Select a pin on the chart, in the **Pins here** row of its town or in the **Pins** list. The details box then shows:

- eight **marks**, each with its name: Pin, Alert, Favourite, Bargain, Anchorage, Route, Hazard and Scout;
- a **note** of up to 60 characters, saved when you press Enter or leave the field;
- **Goods**, closed until you open it: the icon of any of the 25 goods instead of a mark. For a pin that shows a good it reads "Good · Wine";
- **Remove pin**. After a removal the details box offers **Undo** until the next pin action.

Each choice is saved as you make it. **Set course** sails to a pin, or to the approach of a pinned town.

A town carries one pin per good. Pinning the same good at the same town again changes the pin that is already there. A town can also carry several plain marks.

## Finding pins again

- **On the chart:** a plain mark is a parchment tack with its foot on the place. Alert and Hazard are red; Favourite and Bargain are brass. A good is a dark medallion with a brass rim. A town's pins sit above and to the left of its dot on a short line, so the dot and the name stay readable. Notes show when the chart is zoomed in to 60 km or less, and for the selected pin.
- **Zoomed out,** a town with several pins shows two of them and "+N" in one pill; selecting it selects the town, whose **Pins here** row lists them all. Pins too close to tell apart share a numbered mark; selecting it zooms in until they separate. The mark holding the selected pin has a bright ring.
- **Ports | Pins:** the toggle above the directory switches to the list of pins. Each row leads with your note, or the port the pin stands by, and carries **Set course** and **Remove**. Search it by note, port or good and order it by distance or age.
- **Layers → Your pins** hides or shows them on the chart.
- **Port directory:** a pinned town's pin button is filled, and its row lists the goods pinned there.

The picture is never the only cue: every pin has its text as a button name and tooltip, and the lists name each mark and good.

## Each captain's own chart

Pins belong to one captain. An account's [other captains](captains.md) have their own charts.

| Who sails | Where pins are kept |
| --- | --- |
| A signed-in captain | On the server, in `captain_chart_pin`. Any browser that sails the captain shows them. |
| A solo voyage (demo, dev server) | In this browser, key `maestrale.mediterranean.pins.v1`, beside the solo purse and hold. |
| A guest on the online build | In the page only: a reload or leaving loses them, like the rest of a guest voyage. |

A chart holds at most 100 pins. Past that, adding a pin is refused with a message; changing and removing pins still work.

## Rules and limits

The limit, the note length and the marks are data: `shared/data/world/chart-pins.json`, read by the game (`frontend/apps/ocean-lab/src/atlas/chartPins.ts`) and the server (`App\Chart\ChartPins`). Changing the marks needs matching artwork in `PinIcon.vue`.

The server never trusts a pin:

- the session decides the account, and the `X-Maestrale-Captain` header only chooses among that account's captains ([tabs](captains.md#tabs));
- the mark must be one of the defined marks, the good a known commodity and the town a known settlement;
- a town's pin takes the town's position from the server's own atlas, whatever the game sent; a free pin must be whole metres inside the chart bounds;
- the note is cut to one line: control characters and runs of spaces become one space, then at most 60 characters. The game shows notes as text, never as HTML.

A pin's position is not the ship's position and is not used by movement, markets or docking.

## Storage and concurrency

`captain_chart_pin`: `id`, `captain_id` (cascades with the captain), `pin_key`, `x`, `z`, `glyph`, `commodity_id`, `settlement_id`, `note`, `created_at`, `updated_at`; unique on (`captain_id`, `pin_key`).

- **Idempotent writes.** The game chooses each pin's id (32 hexadecimal characters). `PUT` with the same id and body any number of times leaves one pin. Removing a pin that is already gone succeeds. A lost answer is therefore safe to send again.
- **Lock.** A `PUT` runs in one transaction that locks the captain row first (`SELECT … FOR UPDATE`, step 1 of the [lock order](../backend/README.md#lock-order)) and takes no other lock. Two tabs pinning at once cannot pass the limit or pin one good twice at one town. It does not change the captain's `revision`: a pin is not economy state and touches no ledger row. A `DELETE` is one statement.
- **Bounded work.** A read is one indexed query of at most 100 rows. Nothing is written per frame: the game sends one request per pin change, in order, and shows the change at once.
- **Rate limits.** Reads use `captain_read`. Writes use `chart_pins`: a burst of 30, then 10 per 10 seconds per account.
- **Failure and reconnect.** A refused or lost change is undone in the game by reading the list again, and the details box says why. If the first read fails, the chart opens without pins and the next change or reload reads them. A session that ended answers 401 and the game shows its signed-out screen.

### Migration and rollback

`Version20261216100000` adds the table. It is additive: the previous release ignores it. `down()` drops the table, and with it every captain's pins; nothing else changes.

## API

See [API](api.md#chart-pins).

## Not done yet

- Pins on the local harbour chart and the minimap: the world chart only.
- Recording the prices seen when a good is pinned. They would go stale, so a pin carries only the captain's own note.
- Dragging a pin to move it, and touch long-press to place one.
- A search box over the Pins list.
- Sharing pins between captains or players.
