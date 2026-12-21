// The Colony — Vincisglobal intern portal.
// Interns sign in with Supabase Auth, claim the invite code Leo gave them,
// then see their tasks, submit work, check in daily and earn honey.
// Every write goes through colony_* database functions; RLS lets an intern
// read only their own rows. Admin side: Leo → Interns.
import { SUPABASE_URL, SUPABASE_KEY } from "../leo/js/config.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const BEE = "../images/brand/bee-128.webp";
const app = $("#app");

const TRACKS = { "data-science": "Data Science", "data-analytics": "Data Analytics", "sales-marketing": "Sales & Marketing", "seo": "SEO", "web-development": "Web Development" };
const LEVELS = [["Egg", 0], ["Larva", 100], ["Worker", 300], ["Forager", 700], ["Builder", 1200], ["Scout", 2000], ["Guardian", 3000], ["Royal", 4500]];
const BADGES = [
  ["first-day", "First flight", "Your first check-in", (s) => s.days >= 1],
  ["streak-3", "Warming up", "A 3-day streak", (s) => s.best >= 3],
  ["streak-7", "Week of honey", "A 7-day streak", (s) => s.best >= 7],
  ["streak-14", "Fortnight forager", "A 14-day streak", (s) => s.best >= 14],
  ["streak-30", "Unstoppable", "A 30-day streak", (s) => s.best >= 30],
  ["task-1", "First cell", "First task approved", (s) => s.approved >= 1],
  ["task-5", "Comb builder", "5 tasks approved", (s) => s.approved >= 5],
  ["task-10", "Hive hero", "10 tasks approved", (s) => s.approved >= 10],
  ["ontime-3", "Right on time", "3 tasks approved on time", (s) => s.onTime >= 3],
  ["honey-1000", "Honey hoarder", "1,000 honey", (s) => s.points >= 1000],
];

let recovering = /type=recovery/.test(location.hash);
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "colony-auth" },
});
sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") recovering = true;
  if (event === "SIGNED_OUT") { recovering = false; gate(); }
});
gate();

// ---------- Small helpers ----------
function toast(message, kind = "ok") {
  const t = document.createElement("div");
  t.className = `toast toast--${kind}`;
  t.textContent = message;
  $("#toasts").appendChild(t);
  setTimeout(() => t.classList.add("is-out"), 3200);
  setTimeout(() => t.remove(), 3700);
}
const fmtDate = (iso) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);
function levelOf(points) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1][1]) i++;
  const [name, floor] = LEVELS[i];
  const next = LEVELS[i + 1];
  return { i, name, floor, next: next ? next[1] : null, nextName: next ? next[0] : null, progress: next ? (points - floor) / (next[1] - floor) : 1 };
}
function countUp(el, to, ms = 900) {
  if (!el) return;
  if (reduced) { el.textContent = to.toLocaleString("en-IN"); return; }
  const from = Number(el.dataset.from || 0), t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString("en-IN");
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// A burst of honey-coloured hexagons from a point (celebrations).
function burst(x, y, n = 22) {
  if (reduced) return;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "burst";
    p.style.left = x + "px"; p.style.top = y + "px";
    p.style.background = ["#f2b705", "#d89a00", "#ffe08b", "#fff3c4"][i % 4];
    document.body.appendChild(p);
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.5, d = 70 + Math.random() * 90;
    p.animate([
      { transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 40}px) scale(.3) rotate(${a * 120}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 500, easing: "cubic-bezier(.16,1,.3,1)" }).onfinish = () => p.remove();
  }
}
const burstFrom = (el) => { const r = el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); };

// ---------- Gate ----------
async function gate() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderWelcome();
  if (recovering) return renderNewPassword();
  const { data: me, error } = await sb.rpc("colony_me");
  if (error) return renderCard(`<h1>Can't reach the Colony</h1><p class="muted">${esc(error.message)}</p><button class="btn btn--ghost btn--block" id="retry">Try again</button>`, () => $("#retry").addEventListener("click", gate));
  if (!me) return renderClaim(session.user.email);
  return renderHome(me, session.user);
}

// ---------- Auth screens ----------
function renderCard(inner, bind) {
  app.className = "auth";
  app.innerHTML = `
    <main class="auth__card">
      <div class="auth__brand"><img src="${BEE}" alt="" width="64" height="59"><p>The Colony</p><small>Vincisglobal interns</small></div>
      ${inner}
    </main>`;
  bind?.();
}

function renderWelcome(mode = "signin", message = "") {
  const join = mode === "join";
  renderCard(`
    <div class="seg" role="tablist">
      <button role="tab" class="seg__b${join ? "" : " is-on"}" data-m="signin" aria-selected="${!join}">Sign in</button>
      <button role="tab" class="seg__b${join ? " is-on" : ""}" data-m="join" aria-selected="${join}">Join with invite</button>
    </div>
    <form class="auth__form" id="auth" autocomplete="on" novalidate>
      ${join ? `<p class="auth__hint">Use the email you applied with and the invite code Vincisglobal sent you.</p>` : ""}
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>
      <label class="field"><span>${join ? "Choose a password" : "Password"}</span><input name="password" type="password" autocomplete="${join ? "new-password" : "current-password"}" ${join ? 'minlength="10"' : ""} required></label>
      ${join ? `<label class="field"><span>Invite code</span><input name="code" autocomplete="one-time-code" placeholder="COL-XXXX-XXXX-XXXX" required spellcheck="false" class="code"></label>` : ""}
      <p class="auth__error" role="alert">${esc(message)}</p>
      <button class="btn btn--honey btn--block" type="submit">${join ? "Join the Colony" : "Enter the Colony"}</button>
      ${join ? "" : `<button class="auth__link" type="button" id="forgot">Forgot password?</button>`}
    </form>
    <p class="auth__foot">Not an intern yet? <a href="/careers/">Apply for an internship</a></p>`);
  $$(".seg__b").forEach((b) => b.addEventListener("click", () => renderWelcome(b.dataset.m)));
  $("#forgot")?.addEventListener("click", () => renderForgot($("#auth").email.value.trim()));
  const f = $("#auth"), err = $(".auth__error", f), btn = $("button[type=submit]", f);
  f.email.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const email = f.email.value.trim(), password = f.password.value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "That email doesn't look right."; return; }
    if (join && password.length < 10) { err.textContent = "Use at least 10 characters for your password."; return; }
    if (join && f.code.value.replace(/[^a-z0-9]/gi, "").length < 12) { err.textContent = "Enter the full invite code, like COL-1A2B-3C4D-5E6F."; return; }
    btn.disabled = true;
    try {
      if (!join) {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return gate();
      }
      // Join: create the login (or reuse it if it already exists), then claim.
      let { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error && !/registered|exists/i.test(error.message)) throw error;
      if (!data?.session) {
        const r = await sb.auth.signInWithPassword({ email, password });
        if (r.error) {
          if (/confirm/i.test(r.error.message)) { err.textContent = "Check your inbox and confirm your email, then come back and join."; btn.disabled = false; return; }
          throw r.error;
        }
      }
      const { data: ok, error: e2 } = await sb.rpc("colony_claim", { p_code: f.code.value });
      if (e2) throw e2;
      if (!ok) { await gate(); return; }   // signed in but not linked: the claim screen explains
      sessionStorage.setItem("colony-welcome", "1");
      gate();
    } catch (x) {
      btn.disabled = false;
      err.textContent = x.status === 429 ? "Too many attempts. Wait a few minutes." : join ? (x.message || "Couldn't join. Try again.") : "Those details didn't work.";
      f.password.value = "";
    }
  });
}

function renderClaim(email, message = "") {
  renderCard(`
    <h1>Almost in</h1>
    <p class="muted">You're signed in as <b>${esc(email)}</b>. Enter your invite code to join your track.</p>
    <form class="auth__form" id="claim" novalidate>
      <label class="field"><span>Invite code</span><input name="code" placeholder="COL-XXXX-XXXX-XXXX" required spellcheck="false" class="code" autocomplete="one-time-code"></label>
      <p class="auth__error" role="alert">${esc(message)}</p>
      <button class="btn btn--honey btn--block" type="submit">Join the Colony</button>
      <button class="btn btn--ghost btn--block" type="button" id="out">Use a different account</button>
    </form>
    <p class="auth__foot">The code must be used with the same email you applied with. Codes expire after 14 days; ask Vincisglobal for a new one if needed.</p>`);
  $("#out").addEventListener("click", () => sb.auth.signOut());
  const f = $("#claim");
  f.code.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", f);
    btn.disabled = true;
    const { data: ok, error } = await sb.rpc("colony_claim", { p_code: f.code.value });
    btn.disabled = false;
    if (error || !ok) { $(".auth__error", f).textContent = "That code doesn't match this email, or it has expired."; return; }
    sessionStorage.setItem("colony-welcome", "1");
    gate();
  });
}

function renderForgot(email = "") {
  renderCard(`
    <h1>Reset password</h1>
    <p class="muted">We'll email you a link to choose a new password.</p>
    <form class="auth__form" id="fp" novalidate>
      <label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" required value="${esc(email)}"></label>
      <p class="auth__error" role="alert"></p>
      <button class="btn btn--honey btn--block" type="submit">Send reset link</button>
      <button class="btn btn--ghost btn--block" type="button" id="back">Back to sign in</button>
    </form>`);
  $("#back").addEventListener("click", () => renderWelcome());
  const f = $("#fp");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("button[type=submit]", f).disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail(f.email.value.trim(), { redirectTo: location.origin + location.pathname });
    if (error && error.status === 429) { $(".auth__error", f).textContent = "Too many emails sent. Try again later."; $("button[type=submit]", f).disabled = false; return; }
    renderCard(`<h1>Check your inbox</h1><p class="muted">If that email is in the Colony, a reset link is on its way. Check spam if it isn't there in a minute.</p><button class="btn btn--ghost btn--block" id="back">Back to sign in</button>`,
      () => $("#back").addEventListener("click", () => renderWelcome()));
  });
}

function renderNewPassword() {
  renderCard(`
    <h1>Choose a new password</h1>
    <form class="auth__form" id="np" novalidate>
      <label class="field"><span>New password</span><input name="pw" type="password" autocomplete="new-password" minlength="10" required></label>
      <label class="field"><span>Type it again</span><input name="pw2" type="password" autocomplete="new-password" required></label>
      <p class="auth__error" role="alert"></p>
      <button class="btn btn--honey btn--block" type="submit">Save password</button>
    </form>`);
  const f = $("#np"), err = $(".auth__error", f);
  f.pw.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (f.pw.value.length < 10) { err.textContent = "Use at least 10 characters."; return; }
    if (f.pw.value !== f.pw2.value) { err.textContent = "The two passwords don't match."; return; }
    const { error } = await sb.auth.updateUser({ password: f.pw.value });
    if (error) { err.textContent = error.message; return; }
    recovering = false;
    history.replaceState(null, "", location.pathname);
    toast("Password updated");
    gate();
  });
}

// ---------- Home ----------
let state = null;

async function renderHome(me, user) {
  const [work, log, board] = await Promise.all([
    sb.from("assignments").select("*, task:tasks(*)").order("created_at", { ascending: false }),
    sb.from("points_log").select("amount,reason,created_at").order("created_at", { ascending: false }).limit(20),
    sb.rpc("colony_leaderboard"),
  ]);
  const tasks = work.data || [];
  const approved = tasks.filter((w) => w.status === "approved");
  state = {
    me, user, tasks, log: log.data || [], board: board.data || [],
    stats: {
      days: me.days.length, best: me.best_streak, points: me.points, approved: approved.length,
      onTime: approved.filter((w) => w.due_date && w.submitted_at && w.submitted_at.slice(0, 10) <= w.due_date).length,
    },
    tab: state?.tab || "todo",
  };
  draw();
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Burning the midnight honey" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function draw() {
  const { me, stats } = state;
  const lv = levelOf(me.points);
  const first = me.name.split(" ")[0];
  const daysLeft = me.end_date ? daysBetween(me.today, me.end_date) : null;
  const atRisk = !me.checked_in_today && me.streak > 0;
  const ring = 2 * Math.PI * 52;

  app.className = "home";
  app.innerHTML = `
    <header class="bar">
      <a class="bar__brand" href="#"><img src="${BEE}" alt="" width="34" height="31"><span>The Colony</span></a>
      <span class="bar__track">${esc(TRACKS[me.role] || "")}</span>
      <button class="bar__out" id="out" type="button">Sign out</button>
    </header>

    <main class="wrap">
      <section class="hero">
        <div class="hero__copy">
          <p class="hero__hi">${greeting()}, ${esc(first)}</p>
          <h1 class="hero__title">${me.checked_in_today ? "You showed up today." : atRisk ? `Keep your ${me.streak}-day streak alive.` : "Ready to fly?"}</h1>
          <p class="hero__sub">${daysLeft !== null && daysLeft >= 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left in your internship · ` : ""}Rank <b>#${me.rank}</b> in the colony</p>
        </div>
        <div class="level" aria-label="Level ${lv.i + 1}, ${lv.name}">
          <svg class="level__ring" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" class="level__track"/>
            <circle cx="60" cy="60" r="52" class="level__fill" style="stroke-dasharray:${ring};stroke-dashoffset:${ring}" data-to="${ring * (1 - lv.progress)}"/>
          </svg>
          <div class="level__hex"><small>Level ${lv.i + 1}</small><b>${lv.name}</b></div>
          <p class="level__next">${lv.next ? `${(lv.next - me.points).toLocaleString("en-IN")} honey to ${lv.nextName}` : "Top of the colony"}</p>
        </div>
      </section>

      <section class="stats">
        <div class="stat stat--honey"><span class="stat__ic" aria-hidden="true">${hexIcon("honey")}</span><b id="sHoney" data-from="0">0</b><small>honey</small></div>
        <div class="stat stat--streak${me.streak >= 3 ? " is-hot" : ""}"><span class="stat__ic" aria-hidden="true">${hexIcon("flame")}</span><b id="sStreak" data-from="0">0</b><small>day streak</small></div>
        <div class="stat"><span class="stat__ic" aria-hidden="true">${hexIcon("check")}</span><b>${stats.approved}</b><small>tasks approved</small></div>
        <div class="stat"><span class="stat__ic" aria-hidden="true">${hexIcon("crown")}</span><b>${me.best_streak}</b><small>best streak</small></div>
      </section>

      <div class="cols">
        <div class="col">
          ${checkinCard()}
          ${tasksCard()}
        </div>
        <div class="col">
          ${badgesCard()}
          ${boardCard()}
          ${logCard()}
        </div>
      </div>
    </main>`;

  $("#out").addEventListener("click", () => sb.auth.signOut());
  bindCheckin();
  bindTasks();
  countUp($("#sHoney"), me.points);
  countUp($("#sStreak"), me.streak, 600);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const f = $(".level__fill");
    if (f) f.style.strokeDashoffset = f.dataset.to;
  }));
  celebrateIfNew(lv);
}

function hexIcon(kind) {
  const p = {
    honey: '<path d="M12 3c2.6 3.4 5 6.3 5 9.3A5 5 0 0 1 7 12.3C7 9.3 9.4 6.4 12 3z"/>',
    flame: '<path d="M12 3c.6 3.2 4.5 5 4.5 9.3a4.5 4.5 0 0 1-9 0c0-2 1-3.3 2-4.3.2 1.4.9 2.4 1.9 2.9C11 8.6 11 5.6 12 3z"/>',
    check: '<path d="m6.5 12.5 3.5 3.5 7.5-8"/>',
    crown: '<path d="M4.5 17.5h15M5 15 4 7.5l4.5 3.5L12 5.5l3.5 5.5L20 7.5 19 15z"/>',
  }[kind];
  return `<svg viewBox="0 0 24 24">${p}</svg>`;
}

// ---------- Daily check-in + honeycomb calendar ----------
function checkinCard() {
  const { me } = state;
  const done = new Set(me.days);
  const today = new Date(me.today + "T00:00:00");
  // 5 weeks, Monday-first, ending with this week
  const end = new Date(today); end.setDate(end.getDate() + (7 - ((today.getDay() + 6) % 7) - 1));
  const cells = [];
  for (let i = 34; i >= 0; i--) {
    const d = new Date(end); d.setDate(end.getDate() - i);
    const iso = isoLocal(d);
    const cls = iso === me.today ? (done.has(iso) ? "on today" : "today") : iso > me.today ? "future" : done.has(iso) ? "on" : "";
    cells.push(`<i class="${cls}" title="${fmtDate(iso)}"></i>`);
  }
  return `
    <section class="card checkin${me.checked_in_today ? " is-done" : ""}" id="checkin">
      <header class="card__head"><h2>Daily check-in</h2><span class="card__aside">+10 honey · streak bonuses at 3, 7, 14, 30</span></header>
      ${me.checked_in_today
        ? `<p class="checkin__done"><span class="checkin__tick" aria-hidden="true">${hexIcon("check")}</span>Checked in for today. Come back tomorrow to make it ${me.streak + 1}.</p>`
        : `<form class="checkin__form" id="checkinForm">
            <label class="field"><span>What will you work on today? <small>(optional)</small></span><input name="note" maxlength="280" placeholder="Finish the keyword map, start the audit"></label>
            <button class="btn btn--honey checkin__btn" type="submit">Check in for today</button>
          </form>`}
      <div class="comb" aria-label="Your last five weeks">
        <div class="comb__days" aria-hidden="true"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
        <div class="comb__grid">${cells.join("")}</div>
      </div>
    </section>`;
}

function bindCheckin() {
  const f = $("#checkinForm");
  if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button", f);
    btn.disabled = true;
    const { data: paid, error } = await sb.rpc("colony_checkin", { p_note: f.note.value.trim() });
    if (error) { btn.disabled = false; toast(error.message, "err"); return; }
    burstFrom(btn);
    toast(paid > 10 ? `+${paid} honey: check-in plus a streak bonus!` : `+${paid} honey. See you tomorrow!`);
    const { data: me } = await sb.rpc("colony_me");
    if (me) { state.me = me; state.stats.points = me.points; state.stats.days = me.days.length; state.stats.best = me.best_streak; }
    const { data: log } = await sb.from("points_log").select("amount,reason,created_at").order("created_at", { ascending: false }).limit(20);
    state.log = log || state.log;
    draw();
  });
}

// ---------- Tasks ----------
const TASK_TABS = [["todo", "To do"], ["review", "In review"], ["done", "Done"]];
const inTab = (w, t) => (t === "todo" ? ["todo", "changes"].includes(w.status) : t === "review" ? w.status === "submitted" : w.status === "approved");

function dueLabel(w) {
  if (!w.due_date) return "";
  const d = daysBetween(state.me.today, w.due_date);
  if (w.status === "approved" || w.status === "submitted") return `due ${fmtDate(w.due_date)}`;
  return d < 0 ? `<span class="due due--late">${-d} day${d === -1 ? "" : "s"} late</span>` : d === 0 ? `<span class="due due--soon">due today</span>` : d === 1 ? `<span class="due due--soon">due tomorrow</span>` : `due in ${d} days`;
}

function tasksCard() {
  const { tasks, tab } = state;
  const list = tasks.filter((w) => inTab(w, tab));
  return `
    <section class="card" id="tasks">
      <header class="card__head"><h2>Your tasks</h2>
        <div class="seg seg--sm" role="tablist">${TASK_TABS.map(([k, l]) => {
          const n = tasks.filter((w) => inTab(w, k)).length;
          return `<button class="seg__b${k === tab ? " is-on" : ""}" role="tab" aria-selected="${k === tab}" data-tt="${k}">${l}${n ? ` <i>${n}</i>` : ""}</button>`;
        }).join("")}</div>
      </header>
      ${list.length ? `<ul class="tasks">${list.map((w) => `
        <li><button class="task task--${w.status}" data-w="${w.id}">
          <span class="task__hex" aria-hidden="true">${w.status === "approved" ? hexIcon("check") : ""}</span>
          <span class="task__body"><b>${esc(w.task?.title)}</b><small>${w.status === "changes" ? '<span class="due due--late">changes asked</span> · ' : ""}${dueLabel(w)}</small></span>
          <span class="task__pts">${w.status === "approved" ? `+${w.awarded}` : `${w.task?.points ?? 0}`}</span>
        </button></li>`).join("")}</ul>`
        : `<p class="empty">${tab === "todo" ? (tasks.length ? "All clear. Nothing waiting on you." : "No tasks yet. Your mentor will drop your first one here soon.") : tab === "review" ? "Nothing in review right now." : "Approved work lands here."}</p>`}
    </section>`;
}

function bindTasks() {
  $$("[data-tt]").forEach((b) => b.addEventListener("click", () => {
    state.tab = b.dataset.tt;
    $("#tasks").outerHTML = tasksCard();
    bindTasks();
  }));
  $$("[data-w]").forEach((b) => b.addEventListener("click", () => openTask(state.tasks.find((w) => w.id === b.dataset.w))));
}

function openTask(w) {
  const t = w.task || {};
  const canSubmit = w.status === "todo" || w.status === "changes";
  const onTimeBonus = Math.ceil((t.points || 0) * 0.2);
  const dlg = document.createElement("dialog");
  dlg.className = "sheet";
  dlg.innerHTML = `
    <div class="sheet__inner">
      <header class="sheet__head">
        <span class="sheet__pts"><b>${t.points ?? 0}</b> honey${w.due_date && canSubmit ? ` · +${onTimeBonus} if on time` : ""}</span>
        <button class="sheet__x" type="button" aria-label="Close" data-close>
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </header>
      <h2 class="sheet__title">${esc(t.title)}</h2>
      <p class="sheet__meta">${dueLabel(w)}</p>
      ${w.feedback ? `<div class="sheet__feedback sheet__feedback--${w.status}"><b>${w.status === "approved" ? "Mentor's note" : "What to change"}</b><p>${esc(w.feedback)}</p></div>` : ""}
      ${t.brief ? `<div class="sheet__brief">${esc(t.brief).replace(/\n/g, "<br>")}</div>` : ""}
      ${t.resource_url && /^https?:\/\//.test(t.resource_url) ? `<a class="btn btn--ghost" href="${esc(t.resource_url)}" target="_blank" rel="noopener noreferrer">Open resources</a>` : ""}
      ${canSubmit ? `
        <form class="sheet__form" id="submitForm" novalidate>
          <h3>Hand in your work</h3>
          <label class="field"><span>Link <small>(Drive, GitHub, Colab, Figma…)</small></span><input name="url" type="url" inputmode="url" placeholder="https://" value="${esc(w.submission_url)}"></label>
          <label class="field filepick"><span>Or attach a file <small>(PDF, image, ZIP, Office, CSV · up to 20 MB)</small></span><input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,.csv,.docx,.xlsx,.pptx"></label>
          <label class="field"><span>Note for your mentor <small>(optional)</small></span><textarea name="note" rows="3" maxlength="2000">${esc(w.submission_note)}</textarea></label>
          <p class="auth__error" role="alert"></p>
          <button class="btn btn--honey btn--block" type="submit">Submit for review</button>
        </form>`
        : w.status === "submitted" ? `<p class="sheet__wait">Submitted ${w.submitted_at ? fmtDate(w.submitted_at.slice(0, 10)) : ""}. Your mentor will review it soon.</p>` : ""}
    </div>`;
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  $("[data-close]", dlg).addEventListener("click", close);
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.showModal();

  const f = $("#submitForm", dlg);
  if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $(".auth__error", f), btn = $("button[type=submit]", f);
    err.textContent = "";
    const url = f.url.value.trim(), file = f.file.files[0];
    if (!url && !file) { err.textContent = "Add a link or attach a file."; return; }
    if (url && !/^https?:\/\/\S+\.\S+/.test(url)) { err.textContent = "Links need to start with https://"; return; }
    if (file && file.size > 20 * 1048576) { err.textContent = "That file is over 20 MB. Share a link instead."; return; }
    btn.disabled = true;
    let path = "";
    try {
      if (file) {
        btn.textContent = "Uploading…";
        const safe = file.name.replace(/[^\w.-]+/g, "_").slice(-80);
        path = `${state.user.id}/${w.id}/${Date.now()}-${safe}`;
        const up = await sb.storage.from("submissions").upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (up.error) throw up.error;
      }
      btn.textContent = "Submitting…";
      const { data: paid, error } = await sb.rpc("colony_submit", { p_assignment: w.id, p_url: url, p_note: f.note.value.trim(), p_file: path });
      if (error) throw error;
      burstFrom(btn);
      setTimeout(close, reduced ? 0 : 350);
      toast(paid ? `Submitted! +${paid} honey for showing up today.` : "Submitted! Your mentor has been notified in Leo.");
      const me = (await sb.rpc("colony_me")).data;
      renderHome(me || state.me, state.user);
    } catch (x) {
      btn.disabled = false;
      btn.textContent = "Submit for review";
      err.textContent = /mime|type/i.test(x.message || "") ? "That file type isn't allowed. Use PDF, image, ZIP, Office or CSV, or share a link." : x.message || "Couldn't submit. Try again.";
    }
  });
}

// ---------- Badges, leaderboard, honey log ----------
function badgesCard() {
  const got = BADGES.filter((b) => b[3](state.stats)).length;
  return `
    <section class="card">
      <header class="card__head"><h2>Badges</h2><span class="card__aside">${got} of ${BADGES.length}</span></header>
      <ul class="badges">${BADGES.map(([id, name, desc, test]) => {
        const on = test(state.stats);
        return `<li class="badge${on ? " is-on" : ""}" title="${esc(desc)}"><span class="badge__hex" aria-hidden="true">${badgeGlyph(id)}</span><b>${esc(name)}</b><small>${esc(desc)}</small><span class="sr">${on ? "earned" : "locked"}</span></li>`;
      }).join("")}</ul>
    </section>`;
}
function badgeGlyph(id) {
  if (id.startsWith("streak")) return hexIcon("flame");
  if (id.startsWith("task")) return hexIcon("check");
  if (id.startsWith("honey")) return hexIcon("honey");
  if (id.startsWith("ontime")) return '<svg viewBox="0 0 24 24"><circle cx="12" cy="12.5" r="7"/><path d="M12 9v3.5l2.5 1.5M10 3.5h4"/></svg>';
  return '<svg viewBox="0 0 24 24"><path d="M5 16c3-1 5-4 7-10 2 6 4 9 7 10M9 19h6"/></svg>';
}

function boardCard() {
  const { board } = state;
  if (!board.length) return "";
  return `
    <section class="card">
      <header class="card__head"><h2>Leaderboard</h2><span class="card__aside">all tracks</span></header>
      <ol class="board">${board.slice(0, 10).map((r, i) => `
        <li class="board__row${r.is_me ? " is-me" : ""}">
          <span class="board__n${i < 3 ? ` board__n--${i + 1}` : ""}">${i + 1}</span>
          <span class="board__who"><b>${esc(r.name)}${r.is_me ? " (you)" : ""}</b><small>${esc(TRACKS[r.role] || "")}${r.streak ? ` · ${r.streak}-day streak` : ""}</small></span>
          <span class="board__pts">${Number(r.points).toLocaleString("en-IN")}</span>
        </li>`).join("")}</ol>
    </section>`;
}

function logCard() {
  const { log } = state;
  return `
    <section class="card">
      <header class="card__head"><h2>Honey log</h2></header>
      ${log.length ? `<ul class="log">${log.map((l) => `
        <li><span>${esc(l.reason)}<small>${fmtDate(l.created_at.slice(0, 10))}</small></span><b class="${l.amount < 0 ? "neg" : ""}">${l.amount > 0 ? "+" : ""}${l.amount}</b></li>`).join("")}</ul>`
        : `<p class="empty">Your first check-in fills the first cell.</p>`}
    </section>`;
}

// Level-up and welcome moments (remembered per browser, per intern).
function celebrateIfNew(lv) {
  const key = `colony-level-${state.me.id}`;
  let seen = null;
  try { seen = localStorage.getItem(key); } catch (_) {}
  const welcome = sessionStorage.getItem("colony-welcome");
  if (welcome) sessionStorage.removeItem("colony-welcome");
  try { localStorage.setItem(key, String(lv.i)); } catch (_) {}
  if (welcome) return moment("Welcome to the Colony", `You're in the ${TRACKS[state.me.role]} track. Check in every day, ship your tasks, and watch the honey pile up.`, "Let's go");
  if (seen !== null && lv.i > Number(seen)) moment(`Level up: ${lv.name}!`, lv.nextName ? `Next stop: ${lv.nextName} at ${lv.next.toLocaleString("en-IN")} honey.` : "You've reached the top of the colony.", "Keep flying");
}
function moment(title, text, cta) {
  const dlg = document.createElement("dialog");
  dlg.className = "moment";
  dlg.innerHTML = `<div class="moment__hex"><img src="${BEE}" alt="" width="72" height="66"></div><h2>${esc(title)}</h2><p>${esc(text)}</p><button class="btn btn--honey btn--block" type="button">${esc(cta)}</button>`;
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  $("button", dlg).addEventListener("click", close);
  dlg.addEventListener("cancel", close);
  dlg.showModal();
  setTimeout(() => burstFrom($(".moment__hex", dlg)), 200);
}
