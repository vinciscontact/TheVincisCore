// Leo — boot, authentication (password + TOTP), idle sign-out, shell and router.
import { SUPABASE_URL, SUPABASE_KEY, IDLE_MINUTES } from "./config.js";
import { $, $$, esc, toast } from "./ui.js";
import * as views from "./views.js";
import { docEditor } from "./doc.js";
import { hive } from "./hive.js";
import { interns } from "./interns.js";
import { icon, openBloom, openSearch, sectionOf } from "./nav.js";

const app = $("#app");
const BEE = "../images/brand/bee-128.webp";
let sb = null;
const ctx = { sb: null, settings: null, go: (hash) => (location.hash = hash) };
// Arriving from a password-reset email: the link carries type=recovery in the
// hash (read before supabase-js clears it). The new password is only asked for
// after the two-step code, so a reset needs the inbox AND the authenticator.
let recovering = /type=recovery/.test(location.hash);

// ---------- Boot ----------
if (!SUPABASE_URL || !SUPABASE_KEY) {
  renderAuthCard(`
    <h1>Leo isn't connected yet</h1>
    <p class="muted">Add the Supabase project URL and publishable key to <code>leo/js/config.js</code>, then reload.</p>`);
} else {
  sb = ctx.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "leo-auth" },
  });
  sb.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") recovering = true;
    if (event === "SIGNED_OUT") { recovering = false; gate(); }
  });
  gate();
}

async function gate() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin();
  const { data: aal, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) return renderLogin(error.message);
  if (aal.currentLevel === "aal2") return recovering ? renderNewPassword() : startApp();
  if (aal.nextLevel === "aal2") return renderMfaVerify();
  return renderMfaEnroll();
}

// ---------- Auth screens ----------
function renderAuthCard(inner) {
  app.className = "auth";
  app.innerHTML = `
    <main class="auth__card">
      <img class="auth__bee" src="${BEE}" alt="" width="128" height="118">
      <p class="auth__word">Leo</p>
      ${inner}
    </main>`;
}

function renderLogin(message = "") {
  renderAuthCard(`
    <form class="auth__form" id="login" autocomplete="on">
      <label class="field"><span class="field__label">Email</span>
        <input name="email" type="email" autocomplete="username" required></label>
      <label class="field"><span class="field__label">Password</span>
        <input name="password" type="password" autocomplete="current-password" required></label>
      <p class="auth__error" role="alert">${esc(message)}</p>
      <button class="btn btn--gold btn--block" type="submit">Enter</button>
      <button class="auth__link" type="button" id="forgot">Forgot password?</button>
    </form>`);
  $("#forgot").addEventListener("click", () => renderForgot($("#login").email.value.trim()));
  $("#login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = $("button", f);
    btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false;
    if (error) {
      // Deliberately vague: don't reveal whether the email exists.
      $(".auth__error", f).textContent = error.status === 429 ? "Too many attempts. Wait a few minutes." : "Those details didn't work.";
      f.password.value = "";
      return;
    }
    gate();
  });
}

function renderForgot(email = "") {
  renderAuthCard(`
    <h1>Reset password</h1>
    <p class="muted">We'll email a reset link. You'll also need your authenticator code.</p>
    <form class="auth__form" id="forgotForm">
      <label class="field"><span class="field__label">Email</span>
        <input name="email" type="email" autocomplete="username" required value="${esc(email)}"></label>
      <p class="auth__error" role="alert"></p>
      <button class="btn btn--gold btn--block" type="submit">Send reset link</button>
      <button class="btn btn--ghost btn--block" type="button" id="back">Back to sign in</button>
    </form>`);
  $("#back").addEventListener("click", () => renderLogin());
  const f = $("#forgotForm");
  (email ? $("button[type=submit]", f) : f.email).focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", f);
    btn.disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail(f.email.value.trim(), {
      redirectTo: location.origin + location.pathname,
    });
    btn.disabled = false;
    if (error && error.status === 429) {
      $(".auth__error", f).textContent = "Too many emails sent. Wait a while and try again.";
      return;
    }
    // Same answer either way: don't reveal whether the email has an account.
    renderAuthCard(`
      <h1>Check your inbox</h1>
      <p class="muted">If that email is on Leo, a reset link is on its way. Open it on this device.</p>
      <button class="btn btn--ghost btn--block" id="back">Back to sign in</button>`);
    $("#back").addEventListener("click", () => renderLogin());
  });
}

function renderNewPassword() {
  renderAuthCard(`
    <h1>Choose a new password</h1>
    <form class="auth__form" id="newPw">
      <label class="field"><span class="field__label">New password</span>
        <input name="pw" type="password" autocomplete="new-password" minlength="10" required></label>
      <label class="field"><span class="field__label">Type it again</span>
        <input name="pw2" type="password" autocomplete="new-password" minlength="10" required></label>
      <p class="muted auth__hint">At least 10 characters.</p>
      <p class="auth__error" role="alert"></p>
      <button class="btn btn--gold btn--block" type="submit">Save password</button>
      <button class="btn btn--ghost btn--block" type="button" id="signout">Cancel</button>
    </form>`);
  $("#signout").addEventListener("click", () => sb.auth.signOut());
  const f = $("#newPw");
  f.pw.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $(".auth__error", f);
    if (f.pw.value !== f.pw2.value) { err.textContent = "The two passwords don't match."; return; }
    const btn = $("button[type=submit]", f);
    btn.disabled = true;
    const { error } = await sb.auth.updateUser({ password: f.pw.value });
    btn.disabled = false;
    if (error) {
      err.textContent = error.code === "same_password" ? "That's your current password. Pick a new one."
        : error.code === "weak_password" ? "That password is too weak. Make it longer or less common."
        : error.message;
      return;
    }
    recovering = false;
    history.replaceState(null, "", location.pathname + "#/");
    toast("Password updated.");
    startApp();
  });
}

function codeForm(button) {
  return `
    <form class="auth__form" id="code">
      <label class="field"><span class="field__label">6-digit code from your authenticator app</span>
        <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required class="code-input"></label>
      <p class="auth__error" role="alert"></p>
      <button class="btn btn--gold btn--block" type="submit">${button}</button>
      <button class="btn btn--ghost btn--block" type="button" id="signout">Use a different account</button>
    </form>`;
}

function bindCode(factorId) {
  $("#signout").addEventListener("click", () => sb.auth.signOut());
  const f = $("#code");
  f.code.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", f);
    btn.disabled = true;
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: f.code.value.trim() });
    btn.disabled = false;
    if (error) {
      $(".auth__error", f).textContent = "That code didn't match. Codes refresh every 30 seconds.";
      f.code.value = "";
      return;
    }
    gate();
  });
}

async function renderMfaVerify() {
  const { data } = await sb.auth.mfa.listFactors();
  const factor = data?.totp?.[0];
  if (!factor) return renderMfaEnroll();
  renderAuthCard(`<p class="muted">Two-step check</p>${codeForm("Verify")}`);
  bindCode(factor.id);
}

async function renderMfaEnroll() {
  // Clear any half-finished enrolment before starting a new one.
  const { data: list } = await sb.auth.mfa.listFactors();
  for (const f of list?.all || []) {
    if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Leo" });
  if (error) return renderLogin(error.message);
  renderAuthCard(`
    <h1>Secure Leo</h1>
    <p class="muted">Scan this with Google Authenticator, Microsoft Authenticator or 1Password. You'll need a code from it every time you sign in.</p>
    <img class="auth__qr" src="${data.totp.qr_code}" alt="Authenticator QR code">
    <details class="auth__secret"><summary>Can't scan? Enter this key</summary><code>${esc(data.totp.secret)}</code></details>
    ${codeForm("Turn on two-step sign-in")}`);
  bindCode(data.id);
}

// ---------- Idle sign-out ----------
let idleTimer;
function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    await sb.auth.signOut();
    toast("Signed out after inactivity.", "warn");
  }, IDLE_MINUTES * 60 * 1000);
}

// ---------- App shell ----------
// No sidebar: the queen is the menu. A floating queen-bee button (top-left on
// every page) opens the bloom; other pages also get a slim "‹ Hive" bar.
const TITLES = {
  "#/clients": "Clients", "#/projects": "Projects", "#/quotes": "Quotations",
  "#/invoices": "Invoices", "#/services": "Services", "#/settings": "Settings", "#/interns": "Interns",
};

let started = false;
async function startApp() {
  const { data: settings, error } = await sb.from("settings").select("*").eq("id", 1).maybeSingle();
  if (error || !settings) {
    renderAuthCard(`
      <h1>Not authorised</h1>
      <p class="muted">This account isn't on Leo's admin list.</p>
      <button class="btn btn--ghost btn--block" id="out">Sign out</button>`);
    $("#out").addEventListener("click", () => sb.auth.signOut());
    return;
  }
  ctx.settings = settings;
  ctx.refreshSettings = async () => {
    const { data } = await sb.from("settings").select("*").eq("id", 1).single();
    if (data) ctx.settings = data;
  };

  app.className = "shell";
  app.innerHTML = `
    <header class="topbar">
      <button class="queen-btn" id="queen" type="button" aria-label="Open menu" aria-haspopup="dialog"><span class="bq__rim"><span class="bq__core"><img src="${BEE}" alt="" width="128" height="118"></span></span></button>
      <span class="topbar__brand">Leo</span>
      <a class="topbar__back" href="#/">‹ Hive</a>
      <span class="topbar__title" id="crumb"></span>
      <button class="topbar__find icon-btn" id="find" type="button" aria-label="Find (Ctrl K)">${icon("search")}</button>
    </header>
    <main class="main" id="view" tabindex="-1"></main>`;
  $("#queen").addEventListener("click", (e) => openBloom(ctx, e.currentTarget));
  $("#find").addEventListener("click", () => openSearch(ctx));

  if (!started) {
    started = true;
    window.addEventListener("hashchange", route);
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && app.classList.contains("shell")) {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) openSearch(ctx);
      }
    });
    ["pointerdown", "keydown", "scroll"].forEach((ev) => window.addEventListener(ev, armIdle, { passive: true }));
  }
  armIdle();
  route();
}

// ---------- Router ----------
const ROUTES = [
  [/^#\/?$/, () => hive],
  [/^#\/clients$/, () => views.clients],
  [/^#\/clients\/([\w-]+)$/, () => views.clientDetail],
  [/^#\/projects$/, () => views.projects],
  [/^#\/quotes$/, () => views.docList("quote")],
  [/^#\/invoices$/, () => views.docList("invoice")],
  [/^#\/doc\/new\/(quote|invoice)$/, () => docEditor],
  [/^#\/doc\/([\w-]+)$/, () => docEditor],
  [/^#\/services$/, () => views.services],
  [/^#\/settings$/, () => views.settings],
  [/^#\/interns$/, () => interns],
];

async function route() {
  if (!app.classList.contains("shell")) return;
  const view = $("#view");
  const [hash, query = ""] = (location.hash || "#/").split("?");
  const params = Object.fromEntries(new URLSearchParams(query));
  let match = null, viewFn = views.notFound;
  for (const [re, get] of ROUTES) {
    match = hash.match(re);
    if (match) { viewFn = get(); break; }
  }
  const section = sectionOf(hash);
  document.body.dataset.page = section === "#/" ? "hive" : section.slice(2);
  // Documents name themselves once loaded (doc.js); new ones are known from the hash.
  $("#crumb").textContent = hash.startsWith("#/doc/new/")
    ? (hash.endsWith("invoice") ? "New invoice" : "New quotation")
    : hash.startsWith("#/doc") ? "" : TITLES[section] || "";
  view.innerHTML = `<div class="loading"><img src="${BEE}" alt=""></div>`;
  try {
    await viewFn(view, { ...params, id: match?.[1] }, ctx);
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty"><h2>Something went wrong</h2><p class="muted">${esc(err.message || err)}</p></div>`;
  }
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
