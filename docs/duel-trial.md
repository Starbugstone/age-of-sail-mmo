# Two-captain sea trial

The [practice duel](duels.md) tests whether short polling can support two captains who choose to fight. The two questions are how quickly each player sees a response and whether the players agree about its effect. A third question, whether a shot *feels* fair, needs player ratings.

## What we measured

On 20 December 2026 two ordinary guest sessions on preproduction saw one another on all 30 movement polls. They polled 15 times each at three-second intervals, left the sea and logged out. The median round trip was 97 ms and the 95th percentile was 109 ms, with a maximum of 150 ms. This was an ordinary sailing check on the preceding release, `4788cd87`. It gives no estimate of hosted duel capacity.

The [earlier Kraken runs](pve.md#online-kraken-hunt) provided enough **local** headroom for an isolated two-player trial. Two separate signed-in accounts sailed brigs on the same local PHP and MariaDB sea. Two browser contexts used the compiled client in Edge on a GeForce RTX 2060, one at 1280 × 820 and one with touch input at 390 × 844. Both used Medium quality. The phone viewport shared the desktop GPU.

We tested three formations. The first pair lay parallel at 78 m. The second rowed parallel at 174 m. The third started 174 m apart with one gunner 18° off the beam, just inside the 20° firing arc and outside the 6° gun traverse. That gunner had a **Risk shot** and the opposing gunner had a clear target. Each full battery fires three balls worth 4, 6 and 4 hull points.

The [observer](../frontend/e2e/support/duelTrial.ts) delayed dispatch and delivery of each movement request by the same amount on both helms. For example, 150 ms each way adds 300 ms to a round trip. A clock on the testing machine measured from the actual **Fire** click to the frame after a visible message appeared. An HTTP response or disabled button alone did not count.

- **First response** means the shooter's first visible broadside report or the defender's first visible incoming report.
- **Confirmed result** means the visible hit or miss after the last ball in the volley. It includes the stagger between guns, travel time, any wait for a server poll and the displayed impact. The last ball takes about 0.94 s at 78 m and 1.77 s at 174 m.
- In the simultaneous block both captains fired together. Each might hear of the other's shot through the reply to their own order. In the staggered block one captain held fire until both helms displayed the first result, then waited another 350 ms. This isolates delivery through normal polling. The first shooter alternated.

Each block began with three warm-up duels, one per delay, excluded from the results. Six groups then used all six orders of the delays. Each formation appeared twice per delay in each block. That gives six duels and **12 volleys per row**. We use the nearest rank, so the 95th percentile of twelve observations is the slowest. These small samples describe these runs only.

## Observations

Each cell gives the median and 95th percentile in milliseconds, in that order. The [per-volley data](provenance/duel-timings.csv) include firing order, the time between clicks, each observer's delay, the aim indicator, and the server's damage and flight time.

| Firing order | Added each way | Gunner report | Defender report | Gunner result | Defender result |
| --- | ---: | ---: | ---: | ---: | ---: |
| Simultaneous | 0 ms | 152 / 279 | 271 / 979 | 2417 / 2988 | 1976 / 2977 |
| Simultaneous | 150 ms | 441 / 504 | 505 / 1244 | 2883 / 3197 | 2883 / 3194 |
| Simultaneous | 400 ms | 954 / 1045 | 1049 / 1311 | 3846 / 4043 | 3850 / 4042 |
| Staggered | 0 ms | 119 / 157 | 617 / 1045 | 1981 / 2973 | 2198 / 2945 |
| Staggered | 150 ms | 428 / 470 | 634 / 1103 | 2568 / 2995 | 2577 / 3092 |
| Staggered | 400 ms | 949 / 1063 | 1338 / 2352 | 3494 / 4056 | 3030 / 4004 |

Both helms agreed on all 72 broadsides. The 60 aligned volleys each scored 14 points and all 12 deliberate risk shots missed. The simultaneous clicks were at most 9 ms apart. Staggered clicks were 2.35–4.49 s apart. No page became hidden and no fire receipt was lost. All 36 duels passed the ledger audit. Each captain opened one ammunition bundle, fired three balls and had seven rounds left.

At 400 ms each way, the slowest defender received the first report after **2.35 s** when the captains took turns. In the simultaneous case the slowest such report arrived after **1.31 s**. The slowest confirmed result on either helm took **4.06 s**. Even with no added delay, a confirmed result could take nearly three seconds. The animation shows an order the server has already accepted. A hard turn after seeing enemy smoke cannot undo a shot. The [decision](decisions.md#2026-12-20--practice-duels-on-short-polling) keeps this pace limited to an optional trial.

We also tested the following cases outside the timing sample.

- A refusal opened no ammunition and fired no shots. In a separate accepted duel both crews rowed from 487 m apart to just over 702 m, kept rowing after the result and spent no ammunition. One earlier escape run under heavy local load recovered from a busy sync response. The repeat completed without errors.
- After one broadside, each captain reloaded the page in turn, saw the same 86 points on the struck ship and completed a return shot in the same duel.
- One full fight used eight broadsides with real reloads over about 220 seconds of battle time. The first ball of the last volley hit a ship with two hull points. The log counted only that ball from the last volley. The captain fired 24 rounds and opened exactly three bundles. Both players could review eight entries, toggle the rating controls, dismiss the result and sail on.

## Human checks

No human fairness ratings were collected in the automated runs. To run a playtest, ask both captains to open **Gunnery log** before dismissing the result. Each should rate the broadsides independently, looking at the time, range, side and hit or miss. Record the number of unfair, rated and unrated shots on each helm, separating hits from misses. Leave uncertain shots unrated. A second press clears a rating. These marks stay in the tab and disappear on reload, dismissal or a new duel. The server keeps only the last four volleys for replay, so mark any rejoin and report incomplete logs separately.

Before expanding combat, repeat the two-crew trial under approved conditions on the target host, with separate devices, changing headings, real network jitter and consenting human testers. Record click-to-feedback timing alongside the ratings, missed responses and server errors. Keep the existing protections for ordinary trading and travel.

## Repeat locally

Use the local Docker setup in the [verification guide](quality.md#local-verification). From the repository root, `tools/duel/local.sh` starts a private project with its own database, creates two short-lived accounts, runs the chosen case, audits the ledger, clears those accounts and stops the services. The PHP image and frontend dependencies must already be built. The fixture checks its CLI, application environment, database and isolation marker before creating players.

| Argument | Exercise |
| --- | --- |
| `journey` | Accept, fire on both sides and compare the two hull displays with the receipts |
| `decline` | Refuse an invitation without opening a bundle |
| `escape` | Row from 487 m past the 700 m boundary and check that both crews keep rowing |
| `rejoin` | Reload each tab in turn after the first hit and return fire in the same duel |
| `victory` | Fire eight full broadsides through real reloads, verify the decisive ball and exercise the rating controls |
| `trial` | Run all three formations at 0, 150 and 400 ms each way with simultaneous fire |
| `staggered` | Repeat the nine cases with a delayed reply |
| `manual` | Print local sign-ins and leave both ships ready for two testers until Enter is pressed |

The [browser checks](../frontend/e2e/online-duel.spec.ts) print the per-volley measurements and attach them to the test result. The container runs a smaller matrix in Chromium at Low quality and may use software rendering. Use those runs for correctness. To reproduce the timing experiment, use the compiled build with hardware acceleration, the stated viewports, the measurement observer and the full order rotation above. Save captures only in the ignored lab directory.
