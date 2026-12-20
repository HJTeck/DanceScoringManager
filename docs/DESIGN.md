# Dance Scoring Manager — Design

## Architecture

```
Judge tablets ─┐
Admin laptop ──┼──► Travel router Wi-Fi ──► HUB laptop (Node server + op log) ──► Cloud mirror (later)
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
- Admin hand-picks who advances and the bracket size (no byes needed).
- Seeding: 1 vs last, 2 vs second-last by default; admin can set manually.
- Each battle: judges vote Left / Right / Tie on device, or admin keys hand signals.
- Tie -> one extension round; still tied -> admin decides.

### 7 to Smoke (separate category)
- 8 dancers queue; front two battle; winner stays +1 point, loser to back.
- First to 7 points wins. Optional time limit (settable or none): when time ends, most points wins.
- Each battle by judges' majority.

## Display (LED, custom size)
Modes: logo/idle, sponsor slides, now performing, showcase ranking (revealed from last to first),
battle matchup, bracket, 7-to-smoke board. Default dark theme; organiser backdrop image later.
Participant photos shown when available.

## Build phases
1. Hub, sync engine, roles, QR join  ✓
2. Showcase: setup, judging, admin grid with checks, ranking, reveal, export  ✓
3. Battle: audition, bracket, voting, export  ✓
4. 7 to Smoke with timer  ✓
5. Cloud mirror: public results link, remote monitoring, past events
6. Multi-organisation, branding, polish
