// Deletes expired events and all their picks. Free replacement for Firestore TTL
// (which needs the paid Blaze plan). Runs daily from .github/workflows/cleanup.yml.
//
// Env:
//   FIREBASE_SERVICE_ACCOUNT  service-account JSON (GitHub secret)
//   DRY_RUN=true              only report what would be deleted
//   BACKFILL=true             also give older events (no expireAt) an expiry date: last date + 30 days
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const EXPIRE_DAYS = 30;
const DRY_RUN = process.env.DRY_RUN === "true";
const BACKFILL = process.env.BACKFILL === "true";

if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error("FIREBASE_SERVICE_ACCOUNT is not set.");
  process.exit(1);
}
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();

// Same rule as the app: end of the 30th day after the last date (UTC here).
const expiryFor = (endISO) => {
  const [y, m, d] = endISO.split("-").map(Number);
  return Timestamp.fromDate(new Date(Date.UTC(y, m - 1, d + EXPIRE_DAYS + 1)));
};

if (BACKFILL) {
  const all = await db.collection("events").select("end", "expireAt").get();
  let n = 0;
  for (const doc of all.docs) {
    const { end, expireAt } = doc.data();
    if (expireAt || typeof end !== "string") continue;
    n++;
    console.log(`backfill ${doc.id}: end ${end} -> expireAt ${expiryFor(end).toDate().toISOString()}`);
    if (!DRY_RUN) await doc.ref.update({ expireAt: expiryFor(end) });
  }
  console.log(`Backfilled ${n} older event(s).`);
}

const expired = await db.collection("events").where("expireAt", "<=", Timestamp.now()).get();
console.log(`${expired.size} expired event(s)${DRY_RUN ? " (dry run, nothing deleted)" : ""}.`);
for (const doc of expired.docs) {
  const { title, end } = doc.data();
  console.log(`- ${doc.id} (last date ${end}): ${JSON.stringify(title)}`);
  if (!DRY_RUN) await db.recursiveDelete(doc.ref); // the event and its participants subcollection
}
console.log("Done.");
