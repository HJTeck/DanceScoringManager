# Dance Scoring Manager

Real-time scoring for dance competitions: admin, monitor, judges, MC and LED display, all synced
over the venue Wi-Fi. No internet needed. Design and roadmap: [docs/DESIGN.md](docs/DESIGN.md).

## First-time setup (once per laptop)
1. Install **Node.js 20 or newer** from https://nodejs.org (LTS).
2. Open PowerShell in this folder and run:
   ```
   npm install
   ```

## On event day
1. Connect the hub laptop to the travel router's Wi-Fi.
2. In this folder run:
   ```
   npm start
   ```
   It prints the **Admin PIN** and the address for other devices, e.g. `http://192.168.0.10:8080`.
   If Windows asks whether to allow Node.js on networks, allow **Private networks**.
3. On the laptop open `http://localhost:8080` and log in with the PIN.
4. **Setup** tab: event, judges, category, criteria, participants (paste from Excel).
5. **Devices & QR** tab: each judge scans their own QR code; the monitor, MC and LED computer scan theirs.
   Phones and tablets must be on the same Wi-Fi.
6. The LED computer opens the Display link: double-click for full screen (or press F11).

Keep the terminal window open during the event. Closing it stops the hub; devices keep working
and send their changes when it is started again.

## Your data
Everything is in the `data` folder: `oplog.jsonl` (every change ever made: this is your audit
trail), `secrets.json` (admin PIN and device links) and `uploads` (photos, logos, slides).
**Back up by copying the `data` folder.** Admin → History also has "Download full backup".

To change the admin PIN, stop the hub, edit `adminPin` in `data/secrets.json`, start again.

## Online copy: public results and remote monitoring
The hub can copy everything to a free Cloudflare site in the background, giving you:
- a **public results link** (`https://….workers.dev/live`) for dancers and audience, anywhere
- a **remote monitor** link, and a remote LED display link
- an off-site copy of every event

The event never depends on it: no internet at the venue just means the copy catches up later.

**One-time setup** (needs **Node.js 22 or newer**: https://nodejs.org, LTS):
1. Make a free account at https://dash.cloudflare.com/sign-up
2. In this folder run:
   ```
   npm run cloud:setup
   ```
   A browser opens to log in to Cloudflare; click Allow. The first time it may ask you to pick
   your `workers.dev` name. At the end it prints the address and saves it with a secret key in
   `data/cloud.json`.
3. Restart the hub. Admin → **Devices & QR** → *Online copy* shows "Synced" and the QR codes.

**Choosing what is public:** Admin → **Results** → for each category pick *Hidden* (default),
*Line-up* (dancers, running order, battle pairings and winners, no scores) or *Results*
(adds scores and rankings). A showcase on *Results* has two screens on the public page:
*Running order* and *Ranking & scores*. To hide the scores, pick *Line-up*. Tip: keep showcases on Line-up until after the LED reveal.

On the venue Wi-Fi the same public page also works without internet: `http://<hub address>:8080/live`.

After updating the app, run `npm run cloud:setup` again to upload the new version (the key is kept).

## Try it with demo data
Start the hub, then in a second terminal: `node scripts/demo.js <your admin PIN>`

## For developers
- `npm test`: unit tests for scoring rules and permissions (`shared/`)
- `npm run dev`: hot-reload UI on port 5173 (run `npm run hub` alongside)
- `npm run cloud:dev`: run the cloud copy locally on port 8787 (put `HUB_KEY=…` in `.dev.vars`,
  and point the hub at `http://localhost:8787` in Devices & QR)
- `shared/model.js`: every change is an operation; validation and permissions live here and are
  enforced by the hub. `shared/scoring.js`: ranking, ties and outlier checks.
