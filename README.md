# Arat! Kailan Ba? 📅

A simple, free "when is everyone free?" planner. Create an event with a date range, share the invite link, and everyone taps the days they're free. A heatmap and a "Best days" list show which day works for the most people, and it updates live.

- Static site hosted on **GitHub Pages**
- Data stored in **Firebase Cloud Firestore** (free Spark plan, no credit card, no sleeping or pausing)
- No accounts: people just type their name

## Firebase setup (one time, about 5 minutes)

1. Go to <https://console.firebase.google.com> → **Create a project** (Google Analytics can be off).
2. In the left menu: **Build → Firestore Database → Create database** → choose a location near you → start in **production mode**.
3. Open the **Rules** tab, paste the contents of [`firestore.rules`](firestore.rules), and click **Publish**.
4. **Project settings** (gear icon) → **Your apps** → click the **Web `</>`** icon → register the app (no hosting needed) → copy the `firebaseConfig` values into [`config.js`](config.js).
5. Commit and push. GitHub Pages redeploys automatically.

Stay on the **Spark (free)** plan. Never upgrade to Blaze, and you can never be charged.

The Firebase web config is meant to be public. The security rules in `firestore.rules` stop people from listing every event or editing an event's details.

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
| `config.js` | Your Firebase web config |
| `firestore.rules` | Firestore security rules to paste in the console |
