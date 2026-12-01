# Arat! Kailan Ba? 📅

A simple, free "when is everyone free?" planner. Create an event with a date range (up to 1 year), share the invite link, and everyone taps the days they're free. A heatmap and a "Best days" list show which day works for the most people, and it updates live.

- Static site hosted on **GitHub Pages**, deployed by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) on every push to `main`. Asset URLs are stamped with the commit (`?v=abc1234`) so browsers never load a stale stylesheet or script.
- Data stored in **Firebase Cloud Firestore** (free Spark plan, no credit card, no sleeping or pausing)
- No accounts: people just type their name
- **Polls** for everything else (where to eat, what to do, who brings what): single or multiple choice, anyone can vote or add options, results update live. Votes are stored in each person's record, so they share that person's color.
- **Invite friends**: a ready-to-send, editable message with one-tap Copy and WhatsApp, Messenger, Viber, Telegram, SMS, Email, or the device share menu
- Light and dark themes, following the system by default (System / Light / Dark pill in the header)
- Events and their picks **expire 30 days after the last date**. Old links show an "expired" message, and a free daily GitHub Action deletes the data.

## Firebase setup (one time, about 5 minutes)

1. Go to <https://console.firebase.google.com> → **Create a project** (Google Analytics can be off).
2. In the left menu: **Build → Firestore Database → Create database** → choose a location near you → start in **production mode**.
3. Open the **Rules** tab, paste the contents of [`firestore.rules`](firestore.rules), and click **Publish**.
4. **Project settings** (gear icon) → **Your apps** → click the **Web `</>`** icon → register the app (no hosting needed) → copy the `firebaseConfig` values into [`config.js`](config.js).
5. Commit and push. GitHub Pages redeploys automatically.

Stay on the **Spark (free)** plan. Never upgrade to Blaze, and you can never be charged.

The Firebase web config is meant to be public. The security rules in `firestore.rules` stop people from listing every event or editing an event's details.

## Expiry and cleanup

Each event and each person's picks store an `expireAt` timestamp: the end of the 30th day after the event's last date.

- The app shows "This event has expired" once that time passes, and the Firestore rules stop new picks being saved.
- Firestore's built-in TTL policies only run on the paid Blaze plan. Instead, [`.github/workflows/cleanup.yml`](.github/workflows/cleanup.yml) runs [`scripts/cleanup.mjs`](scripts/cleanup.mjs) every day and deletes expired events together with their picks. It also re-enables its own schedule, since GitHub pauses scheduled workflows in repos with no commits for 60 days.

The job needs one secret:

1. Firebase Console → Project settings → **Service accounts** → **Generate new private key**.
2. `gh secret set FIREBASE_SERVICE_ACCOUNT < path/to/key.json`, then delete the key file.

You can run it by hand from the Actions tab (**Clean up expired events → Run workflow**), with an optional dry run.

If you ever move to Blaze, you can use real TTL instead: add TTL policies on the `expireAt` field for the `events` and `participants` collection groups.

## Deploy rules

```
firebase login
firebase deploy --only firestore:rules
```

## Run locally

Any static server works, for example:

```
npx serve .
```

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell |
| `app.js` | Create event, event page, live availability |
| `style.css` | Styles |
| `assets/` | Link-preview image (`og.png`, 1200×630), app icons, web manifest. Sources in `assets/src/og.html` |
| `invite.js` | Invite panel: message builder, copy, share targets, toast |
| `icons.js` | Inline SVG icons from [Lucide](https://lucide.dev) (ISC License) |
| `config.js` | Your Firebase web config |
| `firestore.rules` | Firestore security rules (`firebase deploy --only firestore:rules`) |
| `scripts/cleanup.mjs` | Deletes expired events and picks (run daily by GitHub Actions) |
