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

## Try it with demo data
Start the hub, then in a second terminal: `node scripts/demo.js <your admin PIN>`

## For developers
- `npm test`: unit tests for scoring rules and permissions (`shared/`)
- `npm run dev`: hot-reload UI on port 5173 (run `npm run hub` alongside)
- `shared/model.js`: every change is an operation; validation and permissions live here and are
  enforced by the hub. `shared/scoring.js`: ranking, ties and outlier checks.
