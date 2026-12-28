# Quest signs

Whatever a story or a commission asks for can be seen where it asks for it. A captain who is sent to a wreck finds a wreck, and whoever pays for an errand stands on the quay. The signs are the ones players know from other role-playing games: a gold **!** over something new, a gold **?** over somebody who waits for what was promised.

[`questMark.ts`](../frontend/apps/ocean-lab/src/atlas/quest/questMark.ts) holds the two signs and their words. They stand over the scene, over the person, on the small chart and on the large one. A **?** also stands over the town's name as the ship approaches; what is new in a town is only known on its quay. Each town has one sign on the charts, with everybody who waits there in its words. On the small chart a sign out of view stands at the edge and shows the way. A promise that any quay can settle has no sign on the charts.

## At sea

Each of the 13 encounters at sea has a scene of its own: the nine that turn up, and the four of the arcs that wait off a named place. [`stagings.ts`](../frontend/apps/ocean-lab/src/atlas/story/scenes/stagings.ts) lists what lies there, where, and what each choice does to it. A test refuses an encounter without a scene and a choice that the story does not offer.

- **Hulls** are the ships of the fleet with their own rig, wear and flag. They ride the shared waves and leave a wake. The wreck on the sandbar is a three-master with her hull holed and her canvas torn. She lies on her side and no longer lifts to the sea.
- **Small things** are painted in code, like the rescue boat: casks, planks, a sandbar, a rock with a lantern, a swimmer, a new volcano. Those that a wave would hide are drawn larger than life.
- **The choice is played.** It begins when the page closes, so that the captain sees it. The stripped wreck goes down, a boat sails off, a cask is taken aboard, candles light one after another. What is left stays until the ship is 1,800 m away. With reduced motion only the result is shown, and smoke and flames stand still.
- **Sail there** ends 95 m short of the mark, beside the scene. The page opens within 200 m of it. The server's own limit of 690 m has not changed.
- **A promise off a named place** has its scene in open water near the anchorage, found on the client. The helm leads there from 9 km, the sign over the water shows from 4 km, and both charts show it from anywhere. Beyond 2,500 m the card gives way to a town in need or a sight close by. The server still asks only that the ship is within 2,500 m of the place.

All of this is scenery. The server, the rules and the messages know nothing of it, and one ship's captain sees only their own. A ship can sail through a scene: movement belongs to the server, and a hull that only one player sees must not stop anybody.

One scene is built at a time. The sign, the card and the charts always lead to the nearest story that is still open. At the same distance a promise goes before something new, and whatever is within hail goes before anything farther off. The scene is that story's too, once the ship is within 4 km, with one exception: a scene just decided stays, without a sign, so that a wreck is seen to go down. When another story is open, the decided scene gives way after three minutes, or sooner when the ship is nearer to the other or within 200 m of it. [`tale.ts`](../frontend/apps/ocean-lab/src/atlas/story/tale.ts) holds both rules.

The code loads in the background once the helm is ready, or with the first story when that comes sooner. A failed download is tried again after a growing pause. A hull that fails to load, or takes longer than three seconds, is stood in for by a painted boat of her size until she can be seen. A failed hull is asked for three more times, then the painted boat stays. So nobody is sent to empty water. A new kind of scene needs an entry in `stagings.ts` and, for a new shape, a function in [`props.ts`](../frontend/apps/ocean-lab/src/atlas/story/scenes/props.ts).

## In town

The sign reads **New** or **Waiting for you** to a screen reader. A name or role stands below the sign. Choose the person, the sign or their name in the destination bar to walk up and talk. **E** speaks to the nearest person within 1.5 m. The paper cards still work from anywhere on the quay. Reduced motion keeps the signs still.

- [Stories](stories.md) bring people to the quay for a first meeting, the start of an arc or a promise. A clerk or messenger speaks for a letter or a council.
- [Commissions](commissions.md) start at a timber board with three papers. The patron waits for a decision or a hand-over. The name comes with the log’s words. Until they load the sign says **Commission agent**, and the order still works. Choosing a trait needs no visit.
- The two sides of the compass rose fill first, starting with returns. Further arrivals stand along the quay. Each errand keeps its place until it ends, even when a name loads or somebody else leaves. The captain stops a step short. These places are local to the captain and leave the shared street plan unchanged.
- The people use the town’s wardrobe, skeletons and greetings. The board is original geometry made with the town’s masonry tools. The scene releases each model and its contact shadow when the errand goes away. Doors, signs and figures give no authority to make a choice or collect silver. They open the same pages and send the same orders as the cards.

[Placement tests](../frontend/apps/ocean-lab/src/port/meetings.test.ts) check four visitors in every town and an outfit for each quay encounter and patron. The [commission journey](../frontend/e2e/journeys-commissions.spec.ts) follows a paper from the board in Venice to the clerk in Marghera. The [quest journey](../frontend/e2e/journeys-quests.spec.ts) strips the wreck, watches her go down and finds her owner in Venice.

## How far it reaches

Every mission carries a sign with its words: on its page, on the paper in hand, on the tracker and beside each open goal of the log.

| Sign | Words | Missions |
| --- | --- | --- |
| One person | **A personal matter** | Stories, commissions, goals, and the Kraken of a solo voyage |
| A town | **A matter for the town** | Town crises: what the town pays, asks and keeps changes for whoever trades there |
| A compass rose | **An event for the whole sea** | The Kraken of the shared sea, one fight for everybody who sails there |

[`reach.ts`](../frontend/apps/ocean-lab/src/atlas/quest/reach.ts) works the level out from the effects that the rules allow, and nobody writes it beside a mission. Each kind of effect has a rating. A new kind does not compile without one, and `reach.test.ts` fails on data that carries an unrated effect. So a mission that one day changes a town says so by itself, and none can claim more than it does.

The sentence beside the sign differs between a solo voyage and the shared sea ([`reachWords.ts`](../frontend/apps/ocean-lab/src/atlas/quest/reachWords.ts)). How much a mission means to its people is another question, and **What is at stake** answers it.

## The reward

No page, slip, chart card or label tells what a mission brings before it is done: no silver, goods, experience, renown, ornament, pennant, standing or friend. It does tell what the captain pays or brings, what may be lost, by when, and that a result is uncertain. Market prices are trade and stay in sight. `pages.test.ts` renders every one of those pages and fails on a gain.

Once a mission is settled a sheet shows what was done, each gain with its amount and where to find it, and what comes next. A step that brings nothing says that it is done and what follows. A story tells it on its own page.

- **The figures are the settled ones:** the receipt of the server, or the save of a solo voyage. After a lost answer the page sends the same order again, which is answered with the same receipt and pays nothing twice.
- **It waits.** [`rewards.ts`](../frontend/apps/ocean-lab/src/atlas/quest/rewards.ts) writes a reward down in this browser before showing it. A fight, a berthing, a reload or a closed tab only delays it. After 1.2 seconds on the screen it counts as seen.
- **It is shown once.** The first tab that shows it takes it from the others.
- **It stays** until the captain puts it away with its button or **Escape**. Several rewards come one after another.
- **Settled on another device,** a commission is told here without its amount: the server's record says that it was paid, not how much.
- **A guest's** rewards end with the page.
