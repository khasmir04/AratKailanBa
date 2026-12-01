// "Invite friends" panel: a ready-to-send message (English or Taglish), copy, and share targets.
import { icon } from "./icons.js?v=__V__";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const LANG_KEY = "akb:lang";

// ---------- toast ----------
let toastEl, toastTimer;
export function toast(msg) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "toast";
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    document.body.append(toastEl);
  }
  // Inside an open modal dialog, the toast must live in the dialog to be visible above the backdrop.
  const host = document.querySelector("dialog[open]") || document.body;
  if (toastEl.parentElement !== host) host.append(toastEl);
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  // Fallback for older browsers / non-secure contexts
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
  (document.querySelector("dialog[open]") || document.body).append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return ok;
}

// ---------- message ----------
const EMOJI = [
  [/christmas|xmas|pasko|noche ?buena/i, "🎄"], [/new ?year|bagong taon/i, "🎆"], [/birthday|b-?day|kaarawan/i, "🎂"],
  [/wedding|kasal/i, "💍"], [/party|celebrat|handaan/i, "🎉"], [/coffee|kape|cafe/i, "☕"],
  [/drink|inom|inuman|bar\b|beer/i, "🍻"], [/dinner|lunch|breakfast|brunch|kain|eat|food|samgyup|ramen|buffet/i, "🍜"],
  [/beach|swim|resort|outing|pool/i, "🏖️"], [/hike|trek|bundok|climb|camp/i, "🥾"], [/trip|travel|road ?trip|lakad|gala|vacation|bakasyon/i, "🚗"],
  [/movie|sine|cinema|film/i, "🎬"], [/game|laro|gaming|board ?game/i, "🎮"], [/concert|gig|music|karaoke|videoke/i, "🎤"],
  [/study|aral|review|meeting|project/i, "📚"], [/reunion|catch ?up|meet ?up|kita|bonding|hangout/i, "🤗"],
];
const emojiFor = (title) => (EMOJI.find(([re]) => re.test(title)) || [, "📅"])[1];

function rangeText(start, end) {
  const L = "en-US";
  const full = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
  if (start === end) return fromISO(start).toLocaleDateString(L, full);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const a = fromISO(start).toLocaleDateString(L, sameYear ? { weekday: "short", month: "short", day: "numeric" } : full);
  return `${a} – ${fromISO(end).toLocaleDateString(L, full)}`;
}

export function buildMessage({ title, note, host, start, end, link }, lang = "en") {
  const em = emojiFor(title);
  const range = rangeText(start, end);
  const one = start === end;
  const lines = lang === "tl"
    ? [
        `${em} ${title}`,
        "",
        `${host ? `Nag-aaya si ${host}!` : "Nag-aaya ako!"} ${one ? "Pwede ka ba sa araw na 'to?" : "Hanap tayo ng araw na free ang lahat."} 🗓️`,
        note ? `\n📝 ${note}` : null,
        "",
        `📆 ${one ? "Petsa" : "Pagpipilian"}: ${range}`,
        "",
        `👉 I-tap ang link, ilagay ang pangalan mo, at i-mark lahat ng araw na free ka:`,
        link,
        "",
        one ? "Kita-kits! ❤️" : "Pipiliin natin ang araw na pinakamaraming free (sana lahat!) ❤️",
      ]
    : [
        `${em} ${title}`,
        "",
        `${host ? `${host} is planning a get-together and wants` : "I'm planning a get-together and want"} ${one ? "to know if you can make it!" : "to find a day that works for everyone!"} 🗓️`,
        note ? `\n📝 ${note}` : null,
        "",
        `📆 ${one ? "Date" : "Dates"}: ${range}`,
        "",
        `👉 Tap the link, add your name, and mark all the days you're free:`,
        link,
        "",
        one ? "Hope to see you there! ❤️" : "We'll choose the day when the most people (hopefully everyone!) are free. ❤️",
      ];
  return lines.filter((l) => l !== null).join("\n");
}

// ---------- panel ----------
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));

const TARGETS = [
  { id: "whatsapp", name: "WhatsApp", color: "#25D366", ic: "messageCircle", href: (m) => `https://wa.me/?text=${encodeURIComponent(m)}` },
  { id: "messenger", name: "Messenger", color: "#0866FF", ic: "messagesSquare", copyFirst: true,
    href: (m, link) => (isMobile() ? `fb-messenger://share/?link=${encodeURIComponent(link)}` : "https://www.messenger.com/") },
  { id: "viber", name: "Viber", color: "#7360F2", ic: "phone", href: (m) => `viber://forward?text=${encodeURIComponent(m)}` },
  { id: "telegram", name: "Telegram", color: "#229ED9", ic: "send",
    href: (m, link) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(m.split("\n").filter((l) => l.trim() !== link).join("\n"))}` },
  { id: "sms", name: "Text", color: "#34C759", ic: "messageSquare", href: (m) => `sms:?&body=${encodeURIComponent(m)}` },
  { id: "email", name: "Email", color: "#6f665c", ic: "mail", href: (m, link, title) => `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(m)}` },
];

let dlg;
export function openInvite(ev) {
  const lang = (() => { try { return localStorage.getItem(LANG_KEY) || "en"; } catch { return "en"; } })();
  dlg?.remove();
  dlg = document.createElement("dialog");
  dlg.className = "sheet";
  dlg.setAttribute("aria-labelledby", "inviteTitle");
  dlg.innerHTML = `<div class="sheet-body">
    <div class="sheet-head">
      <h3 id="inviteTitle">${icon("userPlus")}Invite friends</h3>
      <button class="close" data-close aria-label="Close">${icon("x")}</button>
    </div>
    <div class="sheet-row">
      <div class="seg mini" role="group" aria-label="Message language">
        <button data-lang="en">English</button><button data-lang="tl">Taglish</button>
      </div>
      <button class="linkbtn small" id="resetMsg" hidden>${icon("rotateCcw")}Reset</button>
    </div>
    <textarea id="inviteMsg" rows="11" aria-label="Invite message (you can edit it)" spellcheck="true"></textarea>
    <div class="sheet-actions">
      <button class="btn primary" id="copyMsg">${icon("copy")}<span>Copy message</span></button>
      ${navigator.share ? `<button class="btn" id="nativeShare">${icon("share")}<span>Share…</span></button>` : ""}
    </div>
    <p class="muted small sheet-label">Or send it with</p>
    <div class="targets">
      ${TARGETS.map((t) => `<a class="target" data-t="${t.id}" target="_blank" rel="noopener">
        <span class="tic" style="--b:${t.color}">${icon(t.ic)}</span><span>${t.name}</span></a>`).join("")}
    </div>
    <button class="linkbtn small" id="copyLinkOnly">${icon("link")}Copy just the link</button></div>`;
  document.body.append(dlg);

  const ta = $("#inviteMsg", dlg);
  let generated = "";
  const setLang = (l) => {
    try { localStorage.setItem(LANG_KEY, l); } catch {}
    dlg.querySelectorAll("[data-lang]").forEach((b) => { b.classList.toggle("on", b.dataset.lang === l); b.setAttribute("aria-pressed", String(b.dataset.lang === l)); });
    generated = buildMessage(ev, l);
    ta.value = generated;
    sync();
  };
  const sync = () => {
    $("#resetMsg", dlg).hidden = ta.value === generated;
    dlg.querySelectorAll("[data-t]").forEach((a) => {
      const t = TARGETS.find((x) => x.id === a.dataset.t);
      a.href = t.href(ta.value, ev.link, ev.title);
    });
  };
  ta.addEventListener("input", sync);
  dlg.querySelectorAll("[data-lang]").forEach((b) => (b.onclick = () => {
    if (ta.value !== generated && !confirm("Switching language replaces your edits. Continue?")) return;
    setLang(b.dataset.lang);
  }));
  $("#resetMsg", dlg).onclick = () => { ta.value = generated; sync(); };

  const copyBtn = $("#copyMsg", dlg);
  copyBtn.onclick = async () => {
    if (!(await copyText(ta.value))) return toast("Couldn't copy. Select the message and copy it manually.");
    copyBtn.innerHTML = `${icon("check")}<span>Copied! Paste it in your chat</span>`;
    copyBtn.classList.add("done");
    clearTimeout(copyBtn._t);
    copyBtn._t = setTimeout(() => { copyBtn.innerHTML = `${icon("copy")}<span>Copy message</span>`; copyBtn.classList.remove("done"); }, 2200);
  };
  $("#nativeShare", dlg)?.addEventListener("click", async () => {
    try {
      await navigator.share({ title: ev.title, text: ta.value });
    } catch (e) {
      if (e?.name === "AbortError") return; // closed the share menu
      console.warn("Web Share failed:", e);
      toast("Your device's share menu isn't available here. Copy the message or use an app below.");
    }
  });
  dlg.querySelectorAll("[data-t]").forEach((a) => a.addEventListener("click", async () => {
    const t = TARGETS.find((x) => x.id === a.dataset.t);
    // Messenger can't take pre-filled text from a link, so copy the message first.
    if (t.copyFirst && (await copyText(ta.value))) toast("Message copied. Paste it in Messenger.");
  }));
  $("#copyLinkOnly", dlg).onclick = async () => toast((await copyText(ev.link)) ? "Link copied" : "Couldn't copy the link");

  dlg.querySelector("[data-close]").onclick = () => dlg.close();
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // tap outside
  dlg.addEventListener("close", () => { dlg.remove(); dlg = null; });

  setLang(lang === "tl" ? "tl" : "en");
  dlg.showModal();
  copyBtn.focus();
}
