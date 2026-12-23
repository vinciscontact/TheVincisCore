/* Vincisglobal — certificate verification (/verify/ and /verify/<id>).
   Asks the database's verify_certificate() function, which returns only the
   public details and limits how often one visitor can look things up. */
(() => {
  "use strict";
  const URL_RPC = "https://piakspziguonofuyzigl.supabase.co/rest/v1/rpc/verify_certificate";
  const KEY = "sb_publishable_ZIWjI44AdQO_PsIE-JPJzA_0IrX7yoc";   // public by design; it can only call this function
  const MAIL = "vincis.contact@gmail.com";

  const form = document.getElementById("verifyForm");
  const field = form.elements.id;
  const button = form.querySelector("button");
  const error = document.getElementById("verifyError");
  const result = document.getElementById("verifyResult");
  let latest = 0;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;   // never innerHTML: these values come from a database
    return n;
  };
  const day = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const clean = (v) => v.toUpperCase().replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, "");

  const ICON = {
    valid: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.8 12.4 2.9 2.9 5.6-6"/></svg>',
    revoked: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.8 8.8 6.4 6.4M15.2 8.8l-6.4 6.4"/></svg>',
  };
  function show(kind, title, note, facts, mail) {
    result.className = "verify__result is-" + kind;
    const h = el("h2", "verify__status");
    if (ICON[kind]) h.innerHTML = ICON[kind];
    h.append(title);
    result.replaceChildren(h);
    if (note) {
      const p = el("p", "verify__note", note);
      if (mail) {
        const a = el("a", "", MAIL);
        a.href = "mailto:" + MAIL;
        p.append(" ", a, ".");
      }
      result.append(p);
    }
    if (facts) {
      const dl = el("dl", "verify__facts");
      facts.forEach(([k, v]) => { const d = el("div"); d.append(el("dt", "", k), el("dd", "", v)); dl.append(d); });
      result.append(dl);
    }
    result.focus({ preventScroll: true });
  }

  async function check(id) {
    const mine = ++latest;
    error.textContent = "";
    result.replaceChildren();
    button.disabled = true; button.textContent = "Checking…";
    try {
      const r = await fetch(URL_RPC, {
        method: "POST",
        headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ p_code: id }),
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const c = await r.json();
      if (mine !== latest) return;
      if (c.status === "valid") {
        show("valid", "Verified", "This certificate was issued by Vincisglobal.", [
          ["Intern", c.name], ["College", c.college], ["Role", c.role], ["Project", c.project],
          ["Start date", day(c.start_date)], ["End date", day(c.end_date)], ["Issue date", day(c.issue_date)], ["Certificate ID", c.code],
        ]);
      } else if (c.status === "revoked") {
        show("revoked", "This certificate has been revoked", "It is no longer valid. If you have a question about it, email", null, true);
      } else if (c.status === "limited") {
        show("wait", "Too many checks", "Please wait a minute, then try again.");
      } else {
        show("missing", "Certificate not found", `We have no certificate with the ID ${id}. Check it against the printed certificate, or email`, null, true);
      }
    } catch (x) {
      console.error(x);
      if (mine === latest) show("wait", "Couldn't check right now", "Check your connection and try again. If it keeps happening, email", null, true);
    } finally {
      if (mine === latest) { button.disabled = false; button.textContent = "Verify"; }
    }
  }

  const fromPath = () => { try { return clean(decodeURIComponent(location.pathname.replace(/^\/verify\/?/, "").replace(/\/$/, ""))); } catch (_) { return ""; } };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = clean(field.value);
    if (!id) { error.textContent = "Enter the certificate ID first."; field.focus(); return; }
    field.value = id;
    const path = "/verify/" + encodeURIComponent(id);
    if (/^[A-Z0-9-]+$/.test(id) && location.pathname !== path) history.pushState(null, "", path);
    check(id);
  });
  const open = () => {
    const id = fromPath();
    field.value = id;
    if (id) check(id);
    else { latest++; result.replaceChildren(); button.disabled = false; button.textContent = "Verify"; }
  };
  window.addEventListener("popstate", open);
  open();
})();
