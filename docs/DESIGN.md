# Dance Scoring Manager — Design

## Architecture

```
Judge tablets ─┐
Admin laptop ──┼──► Travel router Wi-Fi ──► HUB laptop (Node server + op log) ──► Cloud mirror (Cloudflare)
Monitor / MC ──┤                                                                   public results link,
LED display ───┘                                                                   remote monitoring
```

- **Hub**: one Node.js process (`npm start`). Serves the web app, holds the data, pushes
  changes to every device over WebSocket. Needs no internet.
- **Data**: an append-only operation log (`data/oplog.jsonl`). Every change (a score, an edit,
  a lock) is one line with who did it and when. Current state = replay of the log. This gives a
  full audit trail and makes backups trivial (copy the `data` folder).
- **Devices**: keep a local copy (IndexedDB) and an outbox. If Wi-Fi drops, judges keep scoring;
  the outbox sends when the connection returns. Each change has a unique id, so resending is safe.
- **Permissions are enforced on the hub**, not just hidden in the UI. Judges never receive
  other judges' scores.

### Cloud mirror
- Runs on Cloudflare's free plan: a Worker serves the same web app, and one Durable Object
  (SQLite storage) keeps a copy of the op log. `cloud/worker.js`, config in `wrangler.jsonc`.
- The hub pushes its log in order (`server/cloud.js`): on every change (batched), plus a 30 s
  heartbeat. Each push says which hub seq it continues from; the cloud refuses gaps, so the copy
  is always an exact prefix of the hub's log. Offline? The hub keeps working and catches up later.
  Photos/slides are copied too (stored in 1 MB pieces).
- Authentication: the hub sends a secret cloud key (Cloudflare secret `HUB_KEY`). Monitor and
  display links work on the cloud too; the cloud only stores SHA-256 hashes of those tokens and
  drops them when the admin makes a new link. Nothing can be changed on the cloud (no admin, no
  judges): it is view only.
- Public page `/live` (on the hub and the cloud): no login. Shows only categories whose
  "Public results page" setting is Line-up (dancers, order, pairings, winners, smoke points) or
  Results (adds rankings with totals; a showcase then has two screens, running order and ranking & scores). Built by `publicState()` in `shared/model.js`; judges' names,
  individual scores and votes, submit status and LED settings never leave. Past events stay listed while they exist on the hub.

### Note on offline installs
Browsers only allow full "install as app / open with no connection" on HTTPS. On the venue LAN
(`http://192.168.x.x`) the page works normally and survives Wi-Fi drops while open; reloading
needs the hub reachable (the hub is local, so no internet needed). The cloud mirror (HTTPS) will
be fully installable.

## Roles

| Role | Joins by | Can |
|---|---|---|
| Admin | Admin PIN | Everything; all edits logged |
| Monitor | QR link | See everything live, change nothing |
| Judge | Personal QR link | Score assigned categories; edit until locked; see own scores ranking |
| MC | QR link | See running order; move "now on stage" / "next" |
| Display | QR link | Full-screen LED output; admin controls what shows |

## Competition rules (from organiser)

### Showcase
- Criteria and max points set per category (vary per organiser). No weights.
- Scores in 0.25 steps (x.00, x.25, x.50, x.75).
- Final = sum of all judges' criteria scores. No drop high/low.
- Ties: shown as TIE; admin sets the order.
- Running order fixed by admin.

### Battle
- Audition by points (like showcase), or each dancer assigned to one judge.
- Whole panel: dancers perform one by one. Assigned: one dancer per judge performs at the same time; round 1 is every
  judge's first dancer, round 2 their second (`stageGroups()` in `shared/scoring.js`). MC or admin moves the rounds.
  The LED lists the next five dancers with their numbers: under each judge, or along the bottom when one by one.
  The public page shows the same lists without judge names (`stageLanes()`, sent as `lanes` by `publicState()`).
- Admin hand-picks who advances and the bracket size (no byes needed).
- Seeding: 1 vs last, 2 vs second-last by default; admin can set manually.
- Each battle: judges vote Left / Right / Tie on device, or admin keys hand signals.
- Tie -> one extension round; still tied -> admin decides.

### 7 to Smoke (separate category)
- 8 dancers queue; front two battle; winner stays +1 point, loser to back.
- First to 7 points wins. Optional time limit (settable or none): when time ends, most points wins.
- Each battle by judges' majority.
- Admin can skip a dancer (to the back, no point), take one out (points kept, can come back at the end of the queue)
  and choose the challenger. These are steps in `cat.smoke.results`, so undo and history cover them.

## Display (LED, custom size)
Modes: logo/idle, sponsor slides, now performing, showcase ranking (revealed from last to first),
battle audition (one dancer, or one per judge), battle bracket (any size) or live matchup, 7-to-smoke board. Minimal look (`client/src/led.css`,
`views/Screen.jsx`): the organiser's background is the design, so the screen adds type only and no colours of its own.
`shared/led.js` reads the picture and picks white or black text plus just enough softening to keep it readable; admin can
override both. All words sit on translucent cards (blurred over a picture, a faint light tint on plain dark). One background for the event,
optionally one per category. Names shrink or wrap so they are never cut off; layouts restack on upright LEDs.
All names and flags in a bracket share one size, the final is bigger; only a name too long for that is shrunk alone.
The showcase screen shows only the performer; who is next is on the MC, monitor and admin pages.
Participant photos shown when available.

## Safeguards (from the trial event)
- A judge's sheet only follows "on stage" when it is empty or submitted, never mid-scoring. Notices
  sit below the scores so the boxes don't move under the judge's finger.
- A battle that opens brings up the vote screen, or a "Vote now" banner if the judge is busy.
- Auto-pick leaves ties for the last places to the admin.
- Locked categories refuse changes to criteria, judges and dancers. Dancers in a bracket or smoke
  queue can't be deleted. These rules live in `protectResults()` in `shared/model.js`.

## State or country
- Each dancer has a free-text state / crew and an optional `country` (a code from `shared/countries.js`).
- Flags are SVG files in `client/public/flags` (from flag-icons, MIT), so they work offline and on
  Windows, which can't draw flag emoji.

## Build phases
1. Hub, sync engine, roles, QR join  ✓
2. Showcase: setup, judging, admin grid with checks, ranking, reveal, export  ✓
3. Battle: audition, bracket, voting, export  ✓
4. 7 to Smoke with timer  ✓
5. Cloud mirror: public results link, remote monitoring, past events  ✓
6. Multi-organisation, branding, polish
