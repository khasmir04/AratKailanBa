import { firebaseConfig } from "./config.js?v=__V__";
import { icon } from "./icons.js?v=__V__";
import { openInvite, toast, copyText } from "./invite.js?v=__V__";

const FB = "https://www.gstatic.com/firebasejs/12.6.0/";
const MAX_AHEAD_DAYS = 365; // how far ahead an event can start (the range itself can then run up to 1 year)
const EXPIRE_DAYS = 30;     // events and picks are deleted this many days after the last date

// Participant colors live in style.css as --p0 … --p11 (with brighter versions for dark mode).
const COLOR_COUNT = 12;

const $ = (s, r = document) => r.querySelector(s);
const app = $("#app");

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const todayISO = () => toISO(new Date());
const monthStart = (iso) => { const d = fromISO(iso); return new Date(d.getFullYear(), d.getMonth(), 1); };
// Longest allowed range: same calendar date one year later.
const oneYearAfter = (iso) => { const d = fromISO(iso); return toISO(new Date(d.getFullYear() + 1, d.getMonth(), d.getDate())); };

// Horizontal swipe (phones): calls onSwipe(+1) for left swipe (next), -1 for right swipe (previous).
function addSwipe(el, onSwipe) {
  let x0 = null, y0 = null;
  el.addEventListener("touchstart", (e) => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1);
  }, { passive: true });
}
// Expires at the end of the 30th day after the last date (local time of whoever computes it).
const expiryFor = (endISO) => addDays(fromISO(endISO), EXPIRE_DAYS + 1);
const SHORT = { weekday: "short", month: "short", day: "numeric" };
const LONG = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const fmt = (s, o = SHORT) => fromISO(s).toLocaleDateString(undefined, o);
const monthLabel = (d) => d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const randId = (n = 10) => {
  const a = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 chars, unbiased with % 32
  return [...crypto.getRandomValues(new Uint8Array(n))].map((x) => a[x % 32]).join("");
};
const showErr = (el, msg) => { el.textContent = msg; el.hidden = false; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// A person's color is baked into their id ("c3-xxxx") when they join, so it never changes.
const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const colorIdx = (pid) => { const m = /^c(\d+)-/.exec(pid); return (m ? +m[1] : hash(pid)) % COLOR_COUNT; };
const colorOf = (pid) => `var(--p${colorIdx(pid)})`;
const dot = (pid) => `<i class="pdot" style="background:${colorOf(pid)}"></i>`;
const nameChips = (people) => people.length
  ? people.map((p) => `<span class="mini">${dot(p.pid)}${esc(p.name)}</span>`).join("")
  : `<span class="muted">—</span>`;

// Month grid: weekday header + leading blanks + one cell per day from cellFn(iso, dayNumber).
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function monthGrid(year, month, cellFn) {
  let html = WEEKDAYS.map((d) => `<div class="wd">${d}</div>`).join("");
  for (let i = 0; i < new Date(year, month, 1).getDay(); i++) html += `<div class="day empty"></div>`;
  const dim = new Date(year, month + 1, 0).getDate();
  for (let d = 1; d <= dim; d++) html += cellFn(toISO(new Date(year, month, d)), d);
  return `<div class="grid">${html}</div>`;
}

// ---------- theme (System / Light / Dark) ----------
// A 3-way pill in the header: left = follow the system, middle = light, right = dark.
const THEME_KEY = "akb:theme";
const THEMES = ["system", "light", "dark"];
const themePill = $("#themePill");
const themeBtns = [...themePill.querySelectorAll("[data-theme-choice]")];
const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || "system"; } catch { return "system"; } };
function applyTheme(choice) {
  if (!THEMES.includes(choice)) choice = "system";
  const root = document.documentElement;
  if (choice === "light" || choice === "dark") root.dataset.theme = choice;
  else delete root.dataset.theme;
  try { choice === "system" ? localStorage.removeItem(THEME_KEY) : localStorage.setItem(THEME_KEY, choice); } catch {}
  // Browser/status bar color: fixed for an explicit choice, per-system otherwise.
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m) => (m.content = choice === "dark" ? "#14110e" : choice === "light" ? "#fbf7f2" : m.media.includes("dark") ? "#14110e" : "#fbf7f2"));
  themePill.style.setProperty("--i", THEMES.indexOf(choice));
  themeBtns.forEach((b) => {
    const on = b.dataset.themeChoice === choice;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1; // arrow keys move between the three
  });
}
themePill.addEventListener("click", (e) => {
  const b = e.target.closest("[data-theme-choice]");
  if (b) applyTheme(b.dataset.themeChoice);
});
themePill.addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const next = THEMES[(THEMES.indexOf(getTheme()) + step + 3) % 3];
  applyTheme(next);
  themeBtns[THEMES.indexOf(next)].focus();
});
applyTheme(getTheme());
requestAnimationFrame(() => requestAnimationFrame(() => themePill.classList.add("ready"))); // animate only real switches

// ---------- boot ----------
const configured = firebaseConfig?.apiKey && !firebaseConfig.apiKey.startsWith("PASTE") && firebaseConfig.projectId;
let db, fs;
const eventId = new URLSearchParams(location.search).get("e");

if (!configured) {
  app.innerHTML = `<section class="card"><h2>Almost there</h2>
    <p class="muted">Firebase isn't configured yet. Paste your Firebase web config into <code>config.js</code>. See the README for steps.</p></section>`;
} else {
  try {
    const { initializeApp } = await import(FB + "firebase-app.js");
    fs = await import(FB + "firebase-firestore.js");
    db = fs.getFirestore(initializeApp(firebaseConfig));
    eventId ? renderEvent(eventId) : renderCreate();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<section class="card state">${icon("wifiOff", "big")}<h2>Couldn't load</h2><p class="muted">Check your internet connection and refresh.</p></section>`;
  }
}

// ---------- create ----------
function renderCreate() {
  const now = new Date();
  const today = todayISO();
  const maxISO = toISO(addDays(now, MAX_AHEAD_DAYS));
  const minMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const st = { view: minMonth, start: null, end: null };

  app.innerHTML = `
  <section class="card">
    <h2>Plan a hangout</h2>
    <p class="muted">Pick the days that could work, share the invite link, and everyone taps the days they're free.</p>
    <form id="create" novalidate>
      <label>What's the plan?
        <input name="title" maxlength="80" required placeholder="e.g. Barkada dinner" autocomplete="off" enterkeyhint="next"></label>
      <label>Notes <span class="muted">(optional)</span>
        <textarea name="note" maxlength="300" rows="2" placeholder="Place, budget, anything else"></textarea></label>
      <label>Your name <span class="muted">(optional)</span>
        <input name="host" maxlength="40" placeholder="e.g. Jullie" autocomplete="given-name" enterkeyhint="next">
        <span class="muted small hint">Shown in the invite ("Jullie is planning…") and adds you to the event.</span></label>
      <div class="field">
        <span class="flabel">Which days could work?</span>
        <p class="muted small" id="rangeHint" aria-live="polite"></p>
        <div class="picker" id="picker"></div>
      </div>
      <p class="error" id="err" hidden></p>
      <button class="btn primary block" type="submit">Create event &amp; get link</button>
    </form>
  </section>`;

  const err = $("#err");
  const draw = () => {
    const y = st.view.getFullYear(), m = st.view.getMonth();
    const lo = st.start, hi = st.end || st.start;
    // While choosing the last day, allow up to 1 year after the first day.
    const limitISO = st.start && !st.end ? oneYearAfter(st.start) : maxISO;
    const lastISO = [limitISO, st.end || ""].sort().pop();
    const maxMonth = monthStart(lastISO);
    if (st.view > maxMonth) st.view = maxMonth;
    $("#picker").innerHTML = `
      <div class="pnav">
        <button type="button" class="navbtn" data-nav="-1" ${st.view > minMonth ? "" : "disabled"} aria-label="Previous month">${icon("chevronLeft")}</button>
        <strong>${monthLabel(st.view)}</strong>
        <button type="button" class="navbtn" data-nav="1" ${st.view < maxMonth ? "" : "disabled"} aria-label="Next month">${icon("chevronRight")}</button>
      </div>
      ${monthGrid(y, m, (iso, d) => {
        const inR = lo && iso >= lo && iso <= hi;
        const off = !inR && (iso < today || iso > limitISO);
        const cls = ["pday", off && "past", inR && "inr", (iso === lo || iso === hi) && "ends", iso === today && "today"].filter(Boolean).join(" ");
        return `<button type="button" class="${cls}" data-d="${iso}" ${off ? "disabled" : ""} aria-pressed="${!!inR}" aria-label="${fmt(iso, LONG)}">${d}</button>`;
      })}`;
    $("#rangeHint").textContent = !lo
      ? "Tap the first day that could work, then the last day. Past days can't be picked."
      : !st.end
        ? `Starts ${fmt(lo)}. Now tap the last day (up to 1 year later; use the arrows to change month), or leave it as a one-day event.`
        : `${fmt(lo, lo.slice(0, 4) === hi.slice(0, 4) ? SHORT : LONG)} – ${fmt(hi, LONG)} · ${plural(daysBetween(lo, hi) + 1, "day")}. Tap any day to start over.`;
  };

  $("#picker").addEventListener("click", (e) => {
    const nav = e.target.closest("[data-nav]");
    if (nav) return move(Number(nav.dataset.nav));
    const b = e.target.closest("button.pday");
    if (!b || b.disabled) return;
    const d = b.dataset.d;
    err.hidden = true;
    if (!st.start || st.end) { st.start = d; st.end = null; }
    else if (d < st.start) { st.start = d; }
    else if (d > oneYearAfter(st.start)) { showErr(err, "Keep the range to 1 year or less."); return; }
    else { st.end = d; }
    draw();
  });
  // Arrows and swipes move one month, within the allowed window.
  const move = (dir) => {
    const next = new Date(st.view.getFullYear(), st.view.getMonth() + dir, 1);
    const prev = $("#picker [data-nav='" + dir + "']");
    if (next < minMonth || prev?.disabled) return;
    st.view = next;
    draw();
  };
  addSwipe($("#picker"), move);
  draw();

  $("#create").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const title = f.get("title").trim();
    const note = f.get("note").trim();
    const host = f.get("host").trim().replace(/\s+/g, " ").slice(0, 40);
    err.hidden = true;
    if (!title) { showErr(err, "Give your event a name."); return $("input[name=title]").focus(); }
    if (!st.start) return showErr(err, "Tap the days that could work on the calendar.");
    const start = st.start, end = st.end || st.start;
    if (start < todayISO()) return showErr(err, "The dates can't be in the past.");

    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = "Creating…";
    try {
      const id = randId();
      const expireAt = fs.Timestamp.fromDate(expiryFor(end)); // used by the daily cleanup
      await fs.setDoc(fs.doc(db, "events", id), {
        title, note, start, end, ...(host ? { host } : {}),
        createdAt: fs.serverTimestamp(),
        expireAt,
      });
      if (host) {
        // Add the organizer as the first person (first color), so they can start picking right away.
        const pid = `c0-${randId(10)}`;
        try {
          await fs.setDoc(fs.doc(db, "events", id, "participants", pid), { name: host, dates: [], updatedAt: fs.serverTimestamp(), expireAt });
          localStorage.setItem(`akb:me:${id}`, pid);
        } catch (x) { console.warn("Couldn't add organizer", x); }
      }
      location.href = `?e=${id}&new=1`;
    } catch (x) {
      console.error(x);
      showErr(err, "Couldn't create the event. Check your connection and try again.");
      btn.disabled = false;
      btn.textContent = "Create event & get link";
    }
  };
}

// ---------- event ----------
async function renderEvent(id) {
  let snap;
  try { snap = await fs.getDoc(fs.doc(db, "events", id)); } catch (x) {
    console.error(x);
    app.innerHTML = `<section class="card state">${icon("wifiOff", "big")}<h2>Couldn't load this event</h2>
      <p class="muted">Check your internet connection, then try again.</p>
      <button class="btn primary" onclick="location.reload()">Try again</button></section>`;
    return;
  }
  if (!snap.exists()) {
    app.innerHTML = `<section class="card state">${icon("linkOff", "big")}<h2>Event not found</h2>
      <p class="muted">The link may be wrong or incomplete, or the event expired. Events are removed ${EXPIRE_DAYS} days after their last date.</p>
      <a class="btn primary" href="./">${icon("plus")}Create a new event</a></section>`;
    return;
  }

  const ev = snap.data();
  // Older events have no expireAt; work it out from the last date.
  const expires = ev.expireAt?.toDate?.() ?? expiryFor(ev.end);
  if (new Date() >= expires) {
    document.title = "Event expired · Arat! Kailan Ba?";
    app.innerHTML = `<section class="card state">${icon("calendarX", "big")}<h2>This event has expired</h2>
      <p><strong>${esc(ev.title)}</strong> covered ${fmt(ev.start, LONG)} to ${fmt(ev.end, LONG)}.</p>
      <p class="muted">Events and everyone's picks are removed ${EXPIRE_DAYS} days after the last date, so this one can't be viewed or edited anymore.</p>
      <a class="btn primary" href="./">${icon("plus")}Plan a new hangout</a></section>`;
    return;
  }
  const dates = [];
  for (let i = 0; i <= daysBetween(ev.start, ev.end); i++) dates.push(toISO(addDays(fromISO(ev.start), i)));
  const inRange = new Set(dates);
  const link = `${location.origin}${location.pathname}?e=${id}`;
  const meKey = `akb:me:${id}`;
  const isPast = (iso) => iso < todayISO();

  const state = {
    people: new Map(),          // pid -> { name, dates[] }
    meId: localStorage.getItem(meKey),
    meName: "",
    mine: new Set(),
    mineLoaded: false,
    selected: null,
    viewIdx: 0,                 // which month of the event is shown
    firstSnap: true,
    mode: "day",                // "day" = tap single days, "range" = tap first + last day
    anchor: null,               // first day of a range in range mode
    drag: null,                 // { action } while mouse-dragging
    polls: [],                  // [{ id, question, options[], multi, by }]
    pollsLoaded: false,
    myVotes: {},                // pollId -> [option indexes]
    openWho: new Set(),         // polls with "who voted" expanded
  };
  // Months the event covers; open on the month of today (or the first upcoming day).
  const months = [];
  for (let m = monthStart(ev.start); m <= fromISO(ev.end); m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(m);
  const monthIdxOf = (iso) => { const d = fromISO(iso); return months.findIndex((m) => m.getFullYear() === d.getFullYear() && m.getMonth() === d.getMonth()); };
  state.viewIdx = Math.max(0, monthIdxOf(dates.find((d) => !isPast(d)) || ev.start));
  const rangeDates = (a, b) => {
    const [i, j] = [dates.indexOf(a), dates.indexOf(b)].sort((x, y) => x - y);
    return dates.slice(i, j + 1).filter((d) => !isPast(d));
  };

  document.title = `${ev.title} · Arat! Kailan Ba?`;
  app.innerHTML = `
    <section class="card">
      <h2>${esc(ev.title)}</h2>
      ${ev.host ? `<p class="planner">${icon("user")}Planned by <strong>${esc(ev.host)}</strong></p>` : ""}
      ${ev.note ? `<p class="note">${esc(ev.note)}</p>` : ""}
      <p class="muted small">Picking between ${fmt(ev.start, LONG)} and ${fmt(ev.end, LONG)}<br>
        This link and all picks expire on ${expires.toLocaleDateString(undefined, LONG)}.</p>
      <div class="share">
        <input id="link" readonly value="${esc(link)}" aria-label="Invite link">
        <button class="btn sq" id="copy" aria-label="Copy link" title="Copy link">${icon("copy")}</button>
      </div>
      <button class="btn primary block invite" id="inviteBtn">${icon("userPlus")}<span>Invite friends</span></button>
    </section>
    <section class="card" id="me"></section>
    <section class="card">
      <div class="cal-head">
        <h3>${icon("users")}Availability</h3>
        <span class="muted small legend"><span>${icon("star", "fill star")}best</span><span>${icon("check")}you</span></span>
      </div>
      <div id="people" class="chips"></div>
      <p class="muted small" id="hint"></p>
      <div id="monthNav"></div>
      <div id="cal"></div>
      <div id="detail" class="detail-wrap"></div>
    </section>
    <section class="card"><h3>${icon("star", "fill star")}Best days</h3><div id="best"></div></section>
    <section class="card" id="pollsCard">
      <div class="cal-head">
        <h3>${icon("vote")}Polls</h3>
        <button class="btn small ghost" id="newPoll">${icon("plus")}New poll</button>
      </div>
      <p class="muted small" id="pollsIntro">Settle the other details too: where to eat, what to do, who brings what.</p>
      <div id="pollForm"></div>
      <div id="polls"></div>
    </section>`;

  const invite = () => openInvite({ title: ev.title, note: ev.note, host: ev.host, start: ev.start, end: ev.end, link,
    polls: state.polls.map((p) => p.question) });
  $("#inviteBtn").onclick = invite;
  $("#link").addEventListener("focus", (e) => e.target.select());
  $("#copy").onclick = async () => {
    const btn = $("#copy");
    if (!(await copyText(link))) return toast("Couldn't copy. Select the link and copy it manually.");
    toast("Link copied");
    btn.innerHTML = icon("check");
    btn.classList.add("done");
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.innerHTML = icon("copy"); btn.classList.remove("done"); }, 1800);
  };
  // Just created: open the invite panel once, then drop ?new=1 from the URL.
  if (new URLSearchParams(location.search).has("new")) {
    history.replaceState(null, "", `?e=${id}`);
    setTimeout(invite, 300);
  }

  // ----- data -----
  const allPeople = () => {
    const list = [];
    for (const [pid, p] of state.people) {
      list.push(pid === state.meId ? { pid, name: p.name, dates: [...state.mine], votes: state.myVotes } : { pid, ...p });
    }
    if (state.meId && state.mineLoaded && !state.people.has(state.meId)) list.push({ pid: state.meId, name: state.meName, dates: [...state.mine], votes: state.myVotes });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  };
  const tally = () => {
    const m = new Map(dates.map((d) => [d, []]));
    for (const p of allPeople()) for (const d of p.dates) if (m.has(d)) m.get(d).push(p);
    return m;
  };

  let saveTimer;
  let saveState = "";
  const statusText = () => `${plural(state.mine.size, "day")} picked${saveState ? ` · ${saveState}` : ""}`;
  const setStatus = (t) => { saveState = t; const s = $("#status"); if (s) s.textContent = statusText(); };
  const save = () => {
    clearTimeout(saveTimer);
    setStatus("Saving…");
    saveTimer = setTimeout(async () => {
      // Poll votes ride along in the same doc, so each person has one record with one color.
      const votes = Object.fromEntries(Object.entries(state.myVotes).filter(([pid, v]) =>
        v.length && (!state.pollsLoaded || state.polls.some((p) => p.id === pid))));
      try {
        await fs.setDoc(fs.doc(db, "events", id, "participants", state.meId), {
          name: state.meName,
          dates: [...state.mine].filter((d) => inRange.has(d)).sort(),
          ...(Object.keys(votes).length ? { votes } : {}),
          updatedAt: fs.serverTimestamp(),
          ...(ev.expireAt ? { expireAt: ev.expireAt } : {}), // same TTL as the event
        });
        setStatus("Saved ✓");
      } catch (x) {
        console.error(x);
        setStatus("Couldn't save. Check your connection.");
      }
    }, 400);
  };

  // ----- render pieces -----
  const renderMe = () => {
    const el = $("#me");
    if (state.meId && !state.mineLoaded) { el.innerHTML = `<p class="muted" style="margin:0">Loading your picks…</p>`; return; }
    if (!state.meId) {
      el.innerHTML = `
        <h3>Add your availability</h3>
        <form class="join" id="join">
          <input name="name" maxlength="40" placeholder="Your name" required autocomplete="given-name" enterkeyhint="go" aria-label="Your name">
          <button class="btn primary" type="submit">Start picking</button>
        </form>
        <p class="error small" id="joinErr" hidden></p>
        <p class="muted small">Already added yourself on another device? Use the same name to edit your days.</p>`;
      $("#join").onsubmit = (e) => {
        e.preventDefault();
        const name = new FormData(e.target).get("name").trim().replace(/\s+/g, " ");
        if (!name) return showErr($("#joinErr"), "Type your name first.");
        const existing = [...state.people].find(([, p]) => p.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          state.meId = existing[0];
          state.meName = existing[1].name;
          state.mine = new Set(existing[1].dates);
          state.myVotes = { ...(existing[1].votes || {}) };
        } else {
          // Give the newcomer the first color nobody in this event has yet.
          const used = new Set([...state.people.keys()].map(colorIdx));
          let idx = [...Array(COLOR_COUNT).keys()].find((i) => !used.has(i));
          if (idx === undefined) idx = state.people.size % COLOR_COUNT;
          state.meId = `c${idx}-${randId(10)}`;
          state.meName = name;
          state.mine = new Set();
          state.myVotes = {};
        }
        state.mineLoaded = true;
        localStorage.setItem(meKey, state.meId);
        document.activeElement?.blur(); // close the phone keyboard
        if (!existing) save();
        renderAll();
      };
    } else {
      el.innerHTML = `
        <div class="cal-head">
          <h3><i class="pdot big" style="background:${colorOf(state.meId)}"></i>Hi, ${esc(state.meName)}! 👋</h3>
          <span class="status" id="status" aria-live="polite">${statusText()}</span>
        </div>
        <div class="tools">
          <div class="seg" role="group" aria-label="Picking mode">
            <button class="${state.mode === "day" ? "on" : ""}" data-mode="day" aria-pressed="${state.mode === "day"}">${icon("calendarCheck")}One day</button>
            <button class="${state.mode === "range" ? "on" : ""}" data-mode="range" aria-pressed="${state.mode === "range"}">${icon("calendarRange")}Range</button>
          </div>
          <button class="btn small ghost" id="clearMine" ${state.mine.size ? "" : "disabled"}>${icon("eraser")}Clear<span class="hide-sm">my days</span></button>
        </div>
        <p class="muted small" style="margin:0">Changes save automatically.
          <button class="linkbtn" id="notMe">Not ${esc(state.meName)}?</button></p>`;
      el.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => {
        state.mode = b.dataset.mode;
        state.anchor = null;
        renderAll();
      }));
      $("#clearMine").onclick = () => {
        if (!confirm("Remove all the days you picked?")) return;
        state.mine.clear();
        state.anchor = null;
        save();
        renderAll();
      };
      $("#notMe").onclick = () => {
        localStorage.removeItem(meKey);
        state.meId = null; state.meName = ""; state.mine = new Set(); state.myVotes = {}; state.mineLoaded = false; state.anchor = null; state.mode = "day";
        renderAll();
      };
    }
  };

  const shortMonth = (m) => m.toLocaleDateString(undefined, { month: "short" })
    + (months[0].getFullYear() !== months[months.length - 1].getFullYear() ? ` '${String(m.getFullYear()).slice(2)}` : "");
  const renderMonthNav = (isTop) => {
    const el = $("#monthNav");
    const m = months[state.viewIdx];
    if (months.length === 1) { el.innerHTML = `<h4 class="mtitle">${monthLabel(m)}</h4>`; return; }
    const meColor = state.meId ? colorOf(state.meId) : null;
    const chips = months.map((mm, i) => {
      const inM = dates.filter((d) => monthIdxOf(d) === i);
      const mineHere = meColor && inM.some((d) => state.mine.has(d));
      const top = inM.some(isTop);
      return `<button class="mchip ${i === state.viewIdx ? "on" : ""}" data-month="${i}" aria-current="${i === state.viewIdx}"
        aria-label="${monthLabel(mm)}${top ? ", has a best day" : ""}${mineHere ? ", you picked days" : ""}">${top ? "★ " : ""}${shortMonth(mm)}${mineHere ? `<i class="pdot" style="background:${meColor}"></i>` : ""}</button>`;
    }).join("");
    el.innerHTML = `
      <div class="pnav">
        <button class="navbtn" data-step="-1" ${state.viewIdx === 0 ? "disabled" : ""} aria-label="Previous month">${icon("chevronLeft")}</button>
        <strong>${monthLabel(m)} <span class="muted small">${state.viewIdx + 1}/${months.length}</span></strong>
        <button class="navbtn" data-step="1" ${state.viewIdx === months.length - 1 ? "disabled" : ""} aria-label="Next month">${icon("chevronRight")}</button>
      </div>
      <div class="mchips" role="tablist" aria-label="Jump to month">${chips}</div>`;
    // Keep the current month's chip in view without scrolling the page.
    const strip = el.querySelector(".mchips"), on = strip.querySelector(".on");
    strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2;
  };
  const showMonth = (i) => {
    if (i < 0 || i >= months.length || i === state.viewIdx) return;
    state.viewIdx = i;
    renderResults();
  };
  $("#monthNav").addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]");
    if (step) return showMonth(state.viewIdx + Number(step.dataset.step));
    const chip = e.target.closest("[data-month]");
    if (chip) showMonth(Number(chip.dataset.month));
  });
  addSwipe($("#cal"), (dir) => showMonth(state.viewIdx + dir));

  const renderCal = (t) => {
    const total = allPeople().length;
    const max = Math.max(0, ...dates.filter((d) => !isPast(d)).map((d) => t.get(d).length));
    const isTop = (iso) => !isPast(iso) && max > 0 && t.get(iso).length === max;
    renderMonthNav(isTop);
    let html = "";
    {
      const m = months[state.viewIdx];
      html += `<div class="month">`;
      html += monthGrid(m.getFullYear(), m.getMonth(), (iso, d) => {
        if (!inRange.has(iso)) return `<div class="day off" aria-hidden="true">${d}</div>`;
        const free = t.get(iso);
        const c = free.length;
        const past = isPast(iso);
        const heat = total ? c / total : 0;
        const cls = ["day", past && "past", state.mine.has(iso) && "mine", isTop(iso) && "top",
          state.selected === iso && "sel", state.anchor === iso && "anchor"].filter(Boolean).join(" ");
        const dots = free.slice(0, 8).map((p) => `<i style="background:${colorOf(p.pid)}"></i>`).join("")
          + (c > 8 ? `<em>+${c - 8}</em>` : "");
        return `<button class="${cls}" style="--heat:${heat.toFixed(3)}" data-d="${iso}"
          aria-pressed="${state.mine.has(iso)}" ${past ? 'aria-disabled="true"' : ""}
          aria-label="${fmt(iso, LONG)}, ${c} of ${total} free${past ? ", past" : ""}">
          <span class="num">${d}</span><span class="dots">${dots}</span></button>`;
      });
      html += `</div>`;
    }
    const cal = $("#cal");
    cal.innerHTML = html;
    cal.style.setProperty("--me", state.meId ? colorOf(state.meId) : "var(--ink)");
    $("#hint").textContent = !state.meId
      ? "Each dot is a person who's free. Add your name above to start picking."
      : state.mode === "range"
        ? (state.anchor ? `Now tap the last day of the range (starting ${fmt(state.anchor)}). You can switch months first.` : "Tap the first day of the range, then the last. Tap a range you already picked to unmark it.")
        : "Tap a day to mark or unmark it. On a computer you can also click and drag.";
  };

  const renderDetail = (t) => {
    const el = $("#detail");
    if (!state.selected) { el.innerHTML = ""; return; }
    const free = t.get(state.selected);
    const freeIds = new Set(free.map((p) => p.pid));
    const notYet = allPeople().filter((p) => !freeIds.has(p.pid));
    el.innerHTML = `<div class="detail" role="status">
      <button class="close" id="closeDetail" aria-label="Close">${icon("x")}</button>
      <strong>${fmt(state.selected, LONG)}${isPast(state.selected) ? ' <span class="muted small">(past)</span>' : ""}</strong>
      <div class="drow"><span class="free">${icon("check")}Free (${free.length})</span><span class="minis">${nameChips(free)}</span></div>
      <div class="drow muted"><span>Not marked (${notYet.length})</span><span class="minis">${nameChips(notYet)}</span></div></div>`;
    $("#closeDetail").onclick = () => { state.selected = null; renderResults(); };
  };

  const renderBest = (t) => {
    const total = allPeople().length;
    const upcoming = [...t].filter(([d]) => !isPast(d));
    const ranked = upcoming.filter(([, a]) => a.length)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, 5);
    $("#best").innerHTML = !upcoming.length
      ? `<p class="muted">All of this event's dates have passed.</p>`
      : ranked.length
        ? `<ul class="best">${ranked.map(([d, a]) => `<li role="button" tabindex="0" data-goto="${d}" aria-label="Show ${fmt(d, LONG)} on the calendar">
            <div class="bl"><span class="d">${fmt(d, ev.start.slice(0, 4) === ev.end.slice(0, 4) ? SHORT : LONG)}</span><span class="c">${a.length === total ? "All 🎉" : `${a.length}/${total}`}</span></div>
            <div class="minis">${nameChips(a)}</div></li>`).join("")}</ul>`
        : `<p class="muted">No picks yet. Share the link to get everyone in!</p>`;
  };

  const gotoDay = (li) => {
    state.selected = li.dataset.goto;
    state.viewIdx = monthIdxOf(li.dataset.goto);
    renderResults();
    $("#monthNav").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  $("#best").addEventListener("click", (e) => { const li = e.target.closest("[data-goto]"); if (li) gotoDay(li); });
  $("#best").addEventListener("keydown", (e) => {
    const li = e.target.closest("[data-goto]");
    if (li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); gotoDay(li); }
  });

  const renderPeople = () => {
    const list = allPeople();
    $("#people").innerHTML = list.length
      ? list.map((p) => `<span class="chip ${p.pid === state.meId ? "me" : ""}" style="--c:${colorOf(p.pid)}">${dot(p.pid)}${esc(p.name)}${p.pid === state.meId ? " (you)" : ""} <span class="muted">${p.dates.length}</span></span>`).join("")
      : `<span class="muted small">Nobody yet. Be the first!</span>`;
  };

  function renderAll() { renderMe(); renderResults(); }
  function renderResults() {
    const t = tally();
    renderCal(t);
    renderDetail(t);
    renderBest(t);
    renderPeople();
    renderPolls();
    const s = $("#status");
    if (s) s.textContent = statusText();
    const c = $("#clearMine");
    if (c) c.disabled = !state.mine.size;
  }

  // ----- interactions -----
  const canEdit = () => state.meId && state.mineLoaded;
  let suppressClick = false;

  $("#cal").addEventListener("click", (e) => {
    const b = e.target.closest("button.day");
    if (!b) return;
    const d = b.dataset.d;
    state.selected = d;
    if (suppressClick) { suppressClick = false; return renderResults(); } // already handled by mouse drag
    if (canEdit() && !isPast(d)) {
      if (state.mode === "range") {
        if (!state.anchor) {
          state.anchor = d;
        } else {
          const span = rangeDates(state.anchor, d);
          const allMine = span.every((x) => state.mine.has(x));
          span.forEach((x) => (allMine ? state.mine.delete(x) : state.mine.add(x)));
          state.anchor = null;
          save();
        }
      } else {
        state.mine.has(d) ? state.mine.delete(d) : state.mine.add(d);
        save();
      }
    }
    renderResults();
  });

  // Mouse click-and-drag paints days in "One day" mode (touch uses Range mode instead, so scrolling still works).
  const paint = (b) => {
    const d = b.dataset.d;
    if (isPast(d)) return;
    state.drag.action === "add" ? state.mine.add(d) : state.mine.delete(d);
    b.classList.toggle("mine", state.drag.action === "add");
  };
  $("#cal").addEventListener("pointerdown", (e) => {
    const b = e.target.closest("button.day");
    if (!b || e.pointerType !== "mouse" || e.button !== 0 || state.mode !== "day" || !canEdit() || isPast(b.dataset.d)) return;
    e.preventDefault();
    state.selected = b.dataset.d;
    state.drag = { action: state.mine.has(b.dataset.d) ? "remove" : "add" };
    paint(b);
    suppressClick = true;
  });
  $("#cal").addEventListener("pointerover", (e) => {
    const b = e.target.closest("button.day");
    if (b && state.drag) paint(b);
  });
  window.addEventListener("pointerup", () => {
    if (!state.drag) return;
    state.drag = null;
    save();
    renderResults();
    setTimeout(() => (suppressClick = false), 0);
  });

  // ----- polls -----
  const MAX_OPTIONS = 20;
  const votesOf = (person, pollId) => person.votes?.[pollId] || [];
  const askToJoin = () => {
    toast("Add your name first, then you can vote.");
    $("#me").scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => $("#join input")?.focus({ preventScroll: true }), 350);
  };

  function renderPolls(force = false) {
    const el = $("#polls");
    if (!el) return;
    // Don't wipe an "Add an option" box someone is typing in (votes arriving live would redraw it).
    if (!force && document.activeElement?.closest?.("#polls .addopt")) return;
    $("#pollsIntro").hidden = state.polls.length > 0;
    if (!state.pollsLoaded) { el.innerHTML = ""; return; }
    if (!state.polls.length) { el.innerHTML = ""; return; }
    const people = allPeople();
    el.innerHTML = state.polls.map((p) => {
      const voters = p.options.map((_, i) => people.filter((x) => votesOf(x, p.id).includes(i)));
      const voted = people.filter((x) => votesOf(x, p.id).length);
      const max = Math.max(0, ...voters.map((v) => v.length));
      const mine = new Set(state.myVotes[p.id] || []);
      const kind = p.multi ? "checkbox" : "radio";
      return `<div class="poll" data-poll="${p.id}">
        <div class="poll-q"><strong>${esc(p.question)}</strong>
          <span class="muted small">${p.multi ? "Pick any" : "Pick one"} · ${plural(voted.length, "voter")}${p.by ? ` · asked by ${esc(p.by)}` : ""}</span></div>
        <div class="opts" role="group" aria-label="${esc(p.question)}">${p.options.map((o, i) => {
          const v = voters[i];
          const lead = max > 0 && v.length === max;
          return `<button class="opt ${mine.has(i) ? "on" : ""} ${lead ? "lead" : ""}" data-opt="${i}" role="${kind}" aria-checked="${mine.has(i)}"
              style="--w:${voted.length ? ((v.length / voted.length) * 100).toFixed(1) : 0}%" aria-label="${esc(o)}, ${plural(v.length, "vote")}${lead ? ", leading" : ""}">
            <span class="box ${kind}">${mine.has(i) ? icon("check") : ""}</span>
            <span class="ol">${esc(o)}${lead && voted.length > 1 ? ` ${icon("star", "fill star")}` : ""}</span>
            <span class="ov" aria-hidden="true">${v.slice(0, 5).map((x) => `<i style="background:${colorOf(x.pid)}"></i>`).join("")}${v.length > 5 ? `<em>+${v.length - 5}</em>` : ""}</span>
            <span class="oc" aria-hidden="true">${v.length}</span></button>`;
        }).join("")}</div>
        <div class="poll-foot">
          ${p.options.length < MAX_OPTIONS ? `<button class="linkbtn small" data-addopt>${icon("plus")}Add an option</button>` : "<span></span>"}
          ${voted.length ? `<button class="linkbtn small muted-link" data-who aria-expanded="${state.openWho.has(p.id)}">${state.openWho.has(p.id) ? "Hide votes" : "Who voted?"}</button>` : ""}
        </div>
        <div class="addopt" hidden></div>
        ${state.openWho.has(p.id) && voted.length ? `<div class="who">${p.options.map((o, i) => voters[i].length
          ? `<div class="drow"><span><strong>${esc(o)}</strong></span><span class="minis">${nameChips(voters[i])}</span></div>` : "").join("")}</div>` : ""}
      </div>`;
    }).join("");
  }

  $("#polls").addEventListener("click", async (e) => {
    const pollEl = e.target.closest("[data-poll]");
    if (!pollEl) return;
    const poll = state.polls.find((p) => p.id === pollEl.dataset.poll);
    if (!poll) return;

    const opt = e.target.closest("[data-opt]");
    if (opt) {
      if (!canEdit()) return askToJoin();
      document.activeElement?.blur?.();
      const i = Number(opt.dataset.opt);
      const cur = new Set(state.myVotes[poll.id] || []);
      if (poll.multi) cur.has(i) ? cur.delete(i) : cur.add(i);
      else if (cur.has(i)) cur.clear();
      else { cur.clear(); cur.add(i); }
      state.myVotes = { ...state.myVotes, [poll.id]: [...cur].sort((a, b) => a - b) };
      save();
      renderPolls();
      pollEl.ownerDocument.querySelector(`[data-poll="${poll.id}"] [data-opt="${i}"]`)?.focus({ preventScroll: true });
      return;
    }

    if (e.target.closest("[data-who]")) {
      state.openWho.has(poll.id) ? state.openWho.delete(poll.id) : state.openWho.add(poll.id);
      return renderPolls();
    }

    if (e.target.closest("[data-addopt]")) {
      const box = pollEl.querySelector(".addopt");
      box.hidden = false;
      box.innerHTML = `<form class="join">
          <input maxlength="80" placeholder="New option" aria-label="New option" enterkeyhint="done" required>
          <button class="btn primary small" type="submit">Add</button>
          <button class="btn ghost small sq" type="button" data-cancel aria-label="Cancel">${icon("x")}</button>
        </form><p class="error small" hidden></p>`;
      box.querySelector("input").focus();
      box.querySelector("[data-cancel]").onclick = () => renderPolls(true);
      box.querySelector("form").onsubmit = async (ev2) => {
        ev2.preventDefault();
        const text = box.querySelector("input").value.trim().replace(/\s+/g, " ");
        const errEl = box.querySelector(".error");
        if (!text) return showErr(errEl, "Type the option first.");
        if (poll.options.some((o) => o.toLowerCase() === text.toLowerCase())) return showErr(errEl, "That option is already there.");
        if (poll.options.length >= MAX_OPTIONS) return showErr(errEl, `Polls can have up to ${MAX_OPTIONS} options.`);
        box.querySelector("[type=submit]").disabled = true;
        try {
          // arrayUnion appends on the server, so options added at the same time don't overwrite each other.
          await fs.updateDoc(fs.doc(db, "events", id, "polls", poll.id), { options: fs.arrayUnion(text) });
        } catch (x) {
          console.error(x);
          box.querySelector("[type=submit]").disabled = false;
          showErr(errEl, "Couldn't add it. Check your connection and try again.");
        }
      };
    }
  });

  const renderPollForm = (open) => {
    const el = $("#pollForm");
    $("#newPoll").hidden = open;
    if (!open) { el.innerHTML = ""; return; }
    const optRow = (n) => `<div class="optrow"><input name="opt" maxlength="80" placeholder="Option ${n}" aria-label="Option ${n}" enterkeyhint="next">
      <button type="button" class="btn ghost small sq" data-rm aria-label="Remove option">${icon("x")}</button></div>`;
    el.innerHTML = `<form class="pollform" id="pollF" novalidate>
        <label>Question
          <input name="q" maxlength="120" placeholder="e.g. Where should we eat?" autocomplete="off" enterkeyhint="next"></label>
        <div class="field"><span class="flabel">Options</span>
          <div id="optList">${optRow(1)}${optRow(2)}</div>
          <button type="button" class="linkbtn small" id="moreOpt">${icon("plus")}Add another option</button></div>
        <label class="check"><input type="checkbox" name="multi" checked><span>Let people pick more than one</span></label>
        <p class="muted small">Anyone with the link can vote and add options. Polls can't be deleted, but they expire with the event.</p>
        <p class="error" id="pollErr" hidden></p>
        <div class="row">
          <button class="btn primary" type="submit">${icon("check")}Create poll</button>
          <button class="btn ghost" type="button" id="cancelPoll">Cancel</button>
        </div>
      </form>`;
    const list = $("#optList");
    const renumber = () => {
      const rows = [...list.querySelectorAll(".optrow")];
      rows.forEach((r, i) => {
        const inp = r.querySelector("input");
        inp.placeholder = `Option ${i + 1}`;
        inp.setAttribute("aria-label", `Option ${i + 1}`);
        r.querySelector("[data-rm]").hidden = rows.length <= 2;
      });
      $("#moreOpt").hidden = rows.length >= MAX_OPTIONS;
    };
    const addRow = () => {
      list.insertAdjacentHTML("beforeend", optRow(list.children.length + 1));
      renumber();
      list.lastElementChild.querySelector("input").focus();
    };
    renumber();
    $("#moreOpt").onclick = addRow;
    list.addEventListener("click", (e) => {
      const rm = e.target.closest("[data-rm]");
      if (rm) { rm.parentElement.remove(); renumber(); }
    });
    // Enter in the last option adds a new one (handy on phones); in other fields it moves on.
    $("#pollF").addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.target.tagName !== "INPUT" || e.target.type === "checkbox") return;
      e.preventDefault();
      const inputs = [...$("#pollF").querySelectorAll('input[name="q"], input[name="opt"]')];
      const i = inputs.indexOf(e.target);
      if (i < inputs.length - 1) inputs[i + 1].focus();
      else if (e.target.value.trim() && list.children.length < MAX_OPTIONS) addRow();
    });
    $("#cancelPoll").onclick = () => renderPollForm(false);
    $("#pollF").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target, errEl = $("#pollErr");
      errEl.hidden = true;
      const question = f.q.value.trim().replace(/\s+/g, " ");
      const options = [];
      for (const inp of f.querySelectorAll('input[name="opt"]')) {
        const t = inp.value.trim().replace(/\s+/g, " ");
        if (t && !options.some((o) => o.toLowerCase() === t.toLowerCase())) options.push(t);
      }
      if (!question) { showErr(errEl, "Type a question first."); return f.q.focus(); }
      if (options.length < 2) return showErr(errEl, "Add at least 2 different options.");
      if (!ev.expireAt) return showErr(errEl, "Polls aren't available on this older event. Create a new event to use polls.");
      const btn = f.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        await fs.addDoc(fs.collection(db, "events", id, "polls"), {
          question, options, multi: f.multi.checked,
          ...(state.meName ? { by: state.meName } : {}),
          createdAt: fs.serverTimestamp(),
          expireAt: ev.expireAt, // removed together with the event
        });
        renderPollForm(false);
        toast("Poll added");
      } catch (x) {
        console.error(x);
        btn.disabled = false;
        showErr(errEl, "Couldn't create the poll. Check your connection and try again.");
      }
    };
    $("#pollF").q.focus();
  };
  $("#newPoll").onclick = () => renderPollForm(true);

  fs.onSnapshot(fs.query(fs.collection(db, "events", id, "polls"), fs.orderBy("createdAt")), (qs) => {
    state.polls = qs.docs.map((d) => ({ id: d.id, question: d.data().question, options: d.data().options || [], multi: !!d.data().multi, by: d.data().by }));
    state.pollsLoaded = true;
    // Don't wipe an "add option" box someone is typing in.
    const typing = document.activeElement?.closest?.("#polls .addopt");
    if (!typing) renderPolls();
    else {
      // Their new option just arrived: close the box and redraw.
      const pid = typing.closest("[data-poll]")?.dataset.poll;
      const val = typing.querySelector("input")?.value.trim().toLowerCase();
      if (state.polls.find((p) => p.id === pid)?.options.some((o) => o.toLowerCase() === val)) renderPolls(true);
    }
  }, (err) => {
    console.error(err);
    $("#polls").innerHTML = `<p class="error">Couldn't load polls. Refresh to try again.</p>`;
  });

  // ----- live updates -----
  renderAll();
  fs.onSnapshot(fs.collection(db, "events", id, "participants"), (qs) => {
    state.people = new Map(qs.docs.map((d) => [d.id, { name: d.data().name, dates: d.data().dates || [], votes: d.data().votes || {} }]));
    if (state.firstSnap) {
      state.firstSnap = false;
      // Only re-render if the remembered person no longer exists; otherwise keep any name being typed.
      if (state.meId && !state.people.has(state.meId)) { localStorage.removeItem(meKey); state.meId = null; renderMe(); }
    }
    if (state.meId && !state.mineLoaded && state.people.has(state.meId)) {
      const me = state.people.get(state.meId);
      state.meName = me.name;
      state.mine = new Set(me.dates);
      state.myVotes = { ...me.votes };
      state.mineLoaded = true;
      renderMe();
    }
    if (!state.drag) renderResults();
  }, (err) => {
    console.error(err);
    $("#best").innerHTML = `<p class="error">Couldn't load responses. Refresh to try again.</p>`;
  });
}
