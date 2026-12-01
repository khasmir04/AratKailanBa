import { firebaseConfig } from "./config.js";

const FB = "https://www.gstatic.com/firebasejs/12.6.0/";
const MAX_DAYS = 92;

const $ = (s, r = document) => r.querySelector(s);
const app = $("#app");

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 86400000);
const SHORT = { weekday: "short", month: "short", day: "numeric" };
const LONG = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
const fmt = (s, o = SHORT) => fromISO(s).toLocaleDateString(undefined, o);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const randId = (n = 10) => {
  const a = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 chars, unbiased with % 32
  return [...crypto.getRandomValues(new Uint8Array(n))].map((x) => a[x % 32]).join("");
};
const isISO = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
const showErr = (el, msg) => { el.textContent = msg; el.hidden = false; };
const names = (arr) => arr.length ? arr.map(esc).join(", ") : "—";

// ---------- boot ----------
const configured = firebaseConfig?.apiKey && !firebaseConfig.apiKey.startsWith("PASTE") && firebaseConfig.projectId;
let db, fs;

const eventId = new URLSearchParams(location.search).get("e");

if (!configured) {
  renderSetup();
} else {
  try {
    const { initializeApp } = await import(FB + "firebase-app.js");
    fs = await import(FB + "firebase-firestore.js");
    db = fs.getFirestore(initializeApp(firebaseConfig));
    eventId ? renderEvent(eventId) : renderCreate();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<section class="card"><h2>Couldn't load</h2><p class="muted">Check your internet connection and refresh.</p></section>`;
  }
}

function renderSetup() {
  app.innerHTML = `<section class="card"><h2>Almost there</h2>
    <p class="muted">Firebase isn't configured yet. Paste your Firebase web config into <code>config.js</code>. See the README for steps.</p></section>`;
}

// ---------- create ----------
function renderCreate() {
  const today = new Date();
  app.innerHTML = `
  <section class="card">
    <h2>Plan a hangout</h2>
    <p class="muted">Create an event, share the invite link, and everyone taps the days they're free. The best day shows up automatically.</p>
    <form id="create" novalidate>
      <label>What's the plan?
        <input name="title" maxlength="80" required placeholder="e.g. Barkada dinner" autocomplete="off"></label>
      <label>Notes <span class="muted">(optional)</span>
        <textarea name="note" maxlength="300" rows="2" placeholder="Place, budget, anything else"></textarea></label>
      <div class="row">
        <label>Earliest date<input type="date" name="start" required value="${toISO(today)}"></label>
        <label>Latest date<input type="date" name="end" required value="${toISO(addDays(today, 30))}"></label>
      </div>
      <p class="error" id="err" hidden></p>
      <button class="btn primary" type="submit">Create event &amp; get link</button>
    </form>
  </section>`;

  $("#create").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const title = f.get("title").trim();
    const note = f.get("note").trim();
    const start = f.get("start");
    const end = f.get("end");
    const err = $("#err");
    err.hidden = true;
    if (!title) return showErr(err, "Give your event a name.");
    if (!isISO(start) || !isISO(end)) return showErr(err, "Pick both dates.");
    const span = daysBetween(start, end);
    if (span < 0) return showErr(err, "The latest date must be on or after the earliest date.");
    if (span >= MAX_DAYS) return showErr(err, `Keep the range to ${MAX_DAYS} days or less.`);

    const btn = e.target.querySelector("button");
    btn.disabled = true;
    btn.textContent = "Creating…";
    try {
      const id = randId();
      await fs.setDoc(fs.doc(db, "events", id), { title, note, start, end, createdAt: fs.serverTimestamp() });
      location.href = `?e=${id}`;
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
  try { snap = await fs.getDoc(fs.doc(db, "events", id)); } catch (x) { console.error(x); }
  if (!snap || !snap.exists()) {
    app.innerHTML = `<section class="card"><h2>Event not found</h2>
      <p class="muted">The link may be wrong or incomplete.</p><a class="btn primary" href="./">Create a new event</a></section>`;
    return;
  }

  const ev = snap.data();
  const dates = [];
  for (let i = 0; i <= daysBetween(ev.start, ev.end); i++) dates.push(toISO(addDays(fromISO(ev.start), i)));
  const inRange = new Set(dates);
  const link = `${location.origin}${location.pathname}?e=${id}`;
  const meKey = `akb:me:${id}`;

  const state = {
    people: new Map(),          // pid -> { name, dates[] }
    meId: localStorage.getItem(meKey),
    meName: "",
    mine: new Set(),
    mineLoaded: false,
    selected: null,
    firstSnap: true,
    mode: "day",                // "day" = tap/drag single days, "range" = tap first + last day
    anchor: null,               // first day of a range in range mode
    drag: null,                 // { action: "add" | "remove" } while mouse-dragging
  };
  const rangeDates = (a, b) => {
    const [i, j] = [dates.indexOf(a), dates.indexOf(b)].sort((x, y) => x - y);
    return dates.slice(i, j + 1);
  };

  document.title = `${ev.title} · Arat! Kailan Ba?`;
  app.innerHTML = `
    <section class="card">
      <h2>${esc(ev.title)}</h2>
      ${ev.note ? `<p class="note">${esc(ev.note)}</p>` : ""}
      <p class="muted small">Picking between ${fmt(ev.start, LONG)} and ${fmt(ev.end, LONG)}</p>
      <div class="share">
        <input id="link" readonly value="${esc(link)}" aria-label="Invite link">
        <button class="btn primary" id="copy">Copy invite link</button>
        ${navigator.share ? `<button class="btn" id="shareBtn" aria-label="Share">Share</button>` : ""}
      </div>
    </section>
    <section class="card" id="me"></section>
    <section class="card">
      <div class="cal-head">
        <h3>Availability</h3>
        <div class="legend"><span><i style="background:#fff"></i>nobody</span><span><i style="background:var(--accent)"></i>everyone</span><span>✓ you</span><span>★ best</span></div>
      </div>
      <p class="muted small" id="hint"></p>
      <div id="cal"></div>
      <div id="detail"></div>
    </section>
    <section class="card"><h3>Best days</h3><div id="best"></div></section>
    <section class="card"><h3>Who's in (<span id="count">0</span>)</h3><div id="people" class="chips"></div></section>`;

  $("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText(link); } catch { $("#link").select(); document.execCommand("copy"); }
    $("#copy").textContent = "Copied!";
    setTimeout(() => ($("#copy").textContent = "Copy invite link"), 1500);
  };
  $("#shareBtn")?.addEventListener("click", () =>
    navigator.share({ title: ev.title, text: `When are you free for "${ev.title}"? Pick your days:`, url: link }).catch(() => {}));

  // ----- data -----
  const allPeople = () => {
    const list = [];
    for (const [pid, p] of state.people) {
      list.push(pid === state.meId ? { pid, name: p.name, dates: [...state.mine] } : { pid, ...p });
    }
    if (state.meId && !state.people.has(state.meId)) list.push({ pid: state.meId, name: state.meName, dates: [...state.mine] });
    return list;
  };

  const tally = () => {
    const m = new Map(dates.map((d) => [d, []]));
    for (const p of allPeople()) for (const d of p.dates) if (m.has(d)) m.get(d).push(p.name);
    return m;
  };

  let saveTimer;
  let saveState = "";
  const statusText = () => `${state.mine.size} day${state.mine.size === 1 ? "" : "s"} picked${saveState ? ` · ${saveState}` : ""}`;
  const setStatus = (t) => { saveState = t; const s = $("#status"); if (s) s.textContent = statusText(); };
  const save = () => {
    clearTimeout(saveTimer);
    setStatus("Saving…");
    saveTimer = setTimeout(async () => {
      try {
        await fs.setDoc(fs.doc(db, "events", id, "participants", state.meId), {
          name: state.meName,
          dates: [...state.mine].filter((d) => inRange.has(d)).sort(),
          updatedAt: fs.serverTimestamp(),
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
          <input name="name" maxlength="40" placeholder="Your name" required autocomplete="given-name" aria-label="Your name">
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
        } else {
          state.meId = randId(12);
          state.meName = name;
          state.mine = new Set();
        }
        state.mineLoaded = true;
        localStorage.setItem(meKey, state.meId);
        if (!existing) save();
        renderAll();
      };
    } else {
      el.innerHTML = `
        <div class="cal-head">
          <h3>Hi, ${esc(state.meName)}! 👋</h3>
          <span class="status" id="status">${statusText()}</span>
        </div>
        <div class="tools">
          <div class="seg" role="group" aria-label="Picking mode">
            <button class="${state.mode === "day" ? "on" : ""}" data-mode="day" aria-pressed="${state.mode === "day"}">One day</button>
            <button class="${state.mode === "range" ? "on" : ""}" data-mode="range" aria-pressed="${state.mode === "range"}">Range</button>
          </div>
          <button class="btn small ghost" id="clearMine" ${state.mine.size ? "" : "disabled"}>Clear my days</button>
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
        state.meId = null; state.meName = ""; state.mine = new Set(); state.mineLoaded = false;
        renderAll();
      };
    }
  };

  const renderCal = (t) => {
    const total = allPeople().length;
    const max = Math.max(0, ...[...t.values()].map((a) => a.length));
    const first = fromISO(ev.start), last = fromISO(ev.end);
    let html = "";
    for (let m = new Date(first.getFullYear(), first.getMonth(), 1); m <= last; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const label = m.toLocaleDateString(undefined, { month: "long", year: "numeric" });
      html += `<div class="month"><h4>${label}</h4><div class="grid">`;
      html += ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => `<div class="wd">${d}</div>`).join("");
      for (let i = 0; i < m.getDay(); i++) html += `<div class="day empty"></div>`;
      const dim = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        const iso = toISO(new Date(m.getFullYear(), m.getMonth(), d));
        if (!inRange.has(iso)) { html += `<div class="day off" aria-hidden="true">${d}</div>`; continue; }
        const c = t.get(iso).length;
        const heat = total ? c / total : 0;
        const cls = ["day", state.mine.has(iso) && "mine", c && c === max && "top", heat > 0.55 && "hot", state.selected === iso && "sel", state.anchor === iso && "anchor"].filter(Boolean).join(" ");
        html += `<button class="${cls}" style="--heat:${heat.toFixed(3)}" data-d="${iso}"
          aria-pressed="${state.mine.has(iso)}" aria-label="${fmt(iso, LONG)}, ${c} of ${total} free">
          ${d}${c ? `<span class="n">${c}/${total}</span>` : ""}</button>`;
      }
      html += `</div></div>`;
    }
    $("#cal").innerHTML = html;
    $("#hint").textContent = !state.meId
      ? "Add your name above to start picking. Tap any day to see who's free."
      : state.mode === "range"
        ? (state.anchor ? `Now tap the last day of the range (starting ${fmt(state.anchor)}).` : "Tap the first day of the range, then the last day. Tap a range you already picked to unmark it.")
        : "Tap a day to mark or unmark it. On a computer you can also click and drag across days.";
  };

  const renderDetail = (t) => {
    const el = $("#detail");
    if (!state.selected) { el.innerHTML = ""; return; }
    const free = t.get(state.selected);
    const freeSet = new Set(free);
    const notYet = allPeople().map((p) => p.name).filter((n) => !freeSet.has(n));
    el.innerHTML = `<div class="detail"><strong>${fmt(state.selected, LONG)}</strong>
      <p>✅ Free (${free.length}): ${names(free)}</p>
      <p class="muted">Not marked (${notYet.length}): ${names(notYet)}</p></div>`;
  };

  const renderBest = (t) => {
    const total = allPeople().length;
    const ranked = [...t].filter(([, a]) => a.length).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, 5);
    $("#best").innerHTML = ranked.length
      ? `<ul class="best">${ranked.map(([d, a]) => `<li>
          <span class="d">${fmt(d)}</span>
          <span class="c">${a.length === total ? "All 🎉" : `${a.length}/${total}`}</span>
          <span class="who">${names(a)}</span></li>`).join("")}</ul>`
      : `<p class="muted">No picks yet. Share the link to get everyone in!</p>`;
  };

  const renderPeople = () => {
    const list = allPeople();
    $("#count").textContent = list.length;
    $("#people").innerHTML = list.length
      ? list.sort((a, b) => a.name.localeCompare(b.name)).map((p) =>
          `<span class="chip ${p.pid === state.meId ? "me" : ""}">${esc(p.name)}${p.pid === state.meId ? " (you)" : ""} · ${p.dates.length}</span>`).join("")
      : `<span class="muted">Nobody yet.</span>`;
  };

  function renderAll() {
    renderMe();
    renderResults();
  }
  function renderResults() {
    const t = tally();
    renderCal(t);
    renderDetail(t);
    renderBest(t);
    renderPeople();
    const s = $("#status");
    if (s) s.textContent = statusText();
  }

  const canEdit = () => state.meId && state.mineLoaded;
  let suppressClick = false;

  $("#cal").addEventListener("click", (e) => {
    const b = e.target.closest("button.day");
    if (!b) return;
    const d = b.dataset.d;
    state.selected = d;
    if (suppressClick) { suppressClick = false; renderResults(); return; } // already handled by mouse drag
    if (canEdit()) {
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
    renderAll();
  });

  // Mouse click-and-drag paints days in "One day" mode.
  const paint = (b) => {
    const d = b.dataset.d;
    state.drag.action === "add" ? state.mine.add(d) : state.mine.delete(d);
    b.classList.toggle("mine", state.drag.action === "add");
  };
  $("#cal").addEventListener("pointerdown", (e) => {
    const b = e.target.closest("button.day");
    if (!b || e.pointerType !== "mouse" || e.button !== 0 || state.mode !== "day" || !canEdit()) return;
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
    renderAll();
    setTimeout(() => (suppressClick = false), 0); // in case the click lands outside a day
  });

  // ----- live updates -----
  renderAll();
  fs.onSnapshot(fs.collection(db, "events", id, "participants"), (qs) => {
    state.people = new Map(qs.docs.map((d) => [d.id, { name: d.data().name, dates: d.data().dates || [] }]));
    if (state.firstSnap) {
      state.firstSnap = false;
      // Only re-render if the remembered person no longer exists; otherwise keep any name being typed.
      if (state.meId && !state.people.has(state.meId)) { localStorage.removeItem(meKey); state.meId = null; renderMe(); }
    }
    if (state.meId && !state.mineLoaded && state.people.has(state.meId)) {
      const me = state.people.get(state.meId);
      state.meName = me.name;
      state.mine = new Set(me.dates);
      state.mineLoaded = true;
      renderMe();
    }
    if (!state.drag) renderResults();
  }, (err) => {
    console.error(err);
    $("#best").innerHTML = `<p class="error">Couldn't load responses. Refresh to try again.</p>`;
  });
}
