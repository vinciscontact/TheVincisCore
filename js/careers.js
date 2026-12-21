/* ==========================================================================
   Vincisglobal — Careers (/careers/)
   · role cards and ?role= preselect the track in the form;
   · a mobile apply bar shows once the hero is gone, hides at the form;
   · the Colony demo: one honest check-in with a honey burst;
   · the form uploads the PDF to Supabase Storage, then saves the
     application (supabase-js loads only when the form is near, so the page
     itself stays light). GA4 events: form_start, generate_lead.
   ========================================================================== */
(() => {
  "use strict";

  const SUPABASE_URL = "https://piakspziguonofuyzigl.supabase.co";
  const SUPABASE_KEY = "sb_publishable_ZIWjI44AdQO_PsIE-JPJzA_0IrX7yoc";   // public by design; RLS lets the public only insert
  const MAX_MB = 5;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const track = (name, params) => { try { window.gtag && window.gtag("event", name, params || {}); } catch (_) {} };
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const form = $("#applyForm");
  const apply = $("#apply");

  /* ---- Scroll to the form (Lenis-aware) ---- */
  const goApply = () => {
    const target = apply;
    // page.js keeps Lenis in a global `let`, visible here but not on window
    const ln = typeof lenis !== "undefined" ? lenis : null;   // eslint-disable-line no-undef
    if (ln && typeof ln.scrollTo === "function") ln.scrollTo(target, { offset: -40 });
    else target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  /* ---- Pick a track ---- */
  const pickRole = (slug) => {
    const r = form && form.querySelector(`input[name=role][value="${slug}"]`);
    if (r) { r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); }
  };
  $$("[data-role]").forEach((b) => b.addEventListener("click", () => {
    pickRole(b.dataset.role);
    track("select_item", { item_list_name: "internship_tracks", items: [{ item_id: b.dataset.role }] });
    goApply();
    setTimeout(() => form.name.focus({ preventScroll: true }), reduced ? 0 : 900);
  }));
  const qs = new URLSearchParams(location.search);
  if (qs.get("role")) pickRole(qs.get("role"));

  /* ---- Mobile apply bar: after the hero, not over the form ---- */
  const sticky = $("#stickyApply");
  if (sticky && "IntersectionObserver" in window) {
    let pastHero = false, atForm = false;
    const sync = () => {
      const on = pastHero && !atForm;
      sticky.classList.toggle("is-on", on);
      sticky.setAttribute("aria-hidden", on ? "false" : "true");
      $("a", sticky).tabIndex = on ? 0 : -1;
      document.body.classList.toggle("cr-sticky-on", on);
    };
    new IntersectionObserver(([e]) => { pastHero = !e.isIntersecting; sync(); }).observe($(".cr-hero"));
    new IntersectionObserver(([e]) => { atForm = e.isIntersecting; sync(); }, { rootMargin: "0px 0px -20% 0px" }).observe(apply);
  }

  /* ---- Honey burst (shared by the demo) ---- */
  function burst(x, y, n = 18) {
    if (reduced) return;
    for (let i = 0; i < n; i++) {
      const p = document.createElement("i");
      p.className = "cr-burst";
      p.style.left = x + "px"; p.style.top = y + "px";
      p.style.background = ["#f2b705", "#d89a00", "#ffe08b", "#c5a028"][i % 4];
      document.body.appendChild(p);
      const a = (Math.PI * 2 * i) / n + Math.random() * 0.4;
      const d = 60 + Math.random() * 70;
      p.animate([
        { transform: "translate(-50%,-50%) scale(1)", opacity: 1 },
        { transform: `translate(${Math.cos(a) * d - 5}px, ${Math.sin(a) * d - 5 + 30}px) scale(0.4) rotate(${a * 90}deg)`, opacity: 0 },
      ], { duration: 800 + Math.random() * 400, easing: "cubic-bezier(.16,1,.3,1)" }).onfinish = () => p.remove();
    }
  }
  const countUp = (el, to, ms = 700) => {
    const from = Number(el.textContent.replace(/\D/g, "")) || 0;
    if (reduced) { el.textContent = to.toLocaleString("en-IN"); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e).toLocaleString("en-IN");
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  /* ---- The Colony demo: one check-in ---- */
  const demoBtn = $("#demoBtn");
  if (demoBtn) demoBtn.addEventListener("click", () => {
    const r = demoBtn.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2);
    $("#demoToday").classList.add("on");
    countUp($("#demoHoney"), 340 + 10);
    countUp($("#demoStreak"), 7, 400);
    setTimeout(() => {
      countUp($("#demoHoney"), 350 + 50);
      $("#demoMsg").textContent = "+10 honey, and a 7-day streak bonus of +50.";
    }, reduced ? 0 : 650);
    demoBtn.disabled = true;
    demoBtn.textContent = "Checked in. See you tomorrow";
    track("colony_demo_checkin");
  });

  if (!form) return;

  /* ---- Resume drop zone ---- */
  const drop = $("#drop");
  const fileIn = form.resume;
  const showFile = () => {
    const f = fileIn.files[0];
    const t = $(".cr-drop__text", drop);
    drop.classList.toggle("has-file", !!f);
    drop.classList.remove("is-bad");
    t.innerHTML = f
      ? `<b>${f.name.replace(/[<>&"]/g, "")}</b><small>${(f.size / 1048576).toFixed(1)} MB · tap to change</small>`
      : `<b>Upload your resume</b><small>PDF, up to ${MAX_MB} MB. Drop it here or tap to choose.</small>`;
  };
  fileIn.addEventListener("change", showFile);
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("is-over")));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) { fileIn.files = e.dataTransfer.files; showFile(); }
  });

  /* ---- Load supabase-js only when it's about to be needed ---- */
  let sbPromise = null;
  const loadSupabase = () => sbPromise || (sbPromise = new Promise((resolve, reject) => {
    if (window.supabase) return resolve(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }));
    const s = document.createElement("script");
    s.src = "/leo/vendor/supabase.js";
    s.onload = () => resolve(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }));
    s.onerror = () => { sbPromise = null; reject(new Error("load")); };
    document.head.appendChild(s);
  }));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { loadSupabase().catch(() => {}); io.disconnect(); } }, { rootMargin: "800px 0px" });
    io.observe(apply);
  }
  let started = false;
  form.addEventListener("focusin", () => {
    if (started) return;
    started = true;
    track("form_start", { form_id: "internship_application" });
    loadSupabase().catch(() => {});
  });

  /* ---- Where did they come from (for Leo) ---- */
  const source = (() => {
    const utm = ["utm_source", "utm_medium", "utm_campaign"].map((k) => qs.get(k)).filter(Boolean).join(" / ");
    if (utm) return utm.slice(0, 120);
    try { const h = document.referrer && new URL(document.referrer).hostname; return h && h !== location.hostname ? h.slice(0, 120) : ""; } catch (_) { return ""; }
  })();

  /* ---- Submit ---- */
  const err = $(".cr-form__error", form);
  const btn = $(".cr-form__submit", form);
  const bad = (el, msg) => {
    (el.closest(".cr-drop") || el).classList.add("is-bad");
    err.textContent = msg;
    (el.type === "radio" ? form.querySelector("input[name=role]") : el).focus();
    return false;
  };
  form.addEventListener("input", (e) => {
    e.target.classList && e.target.classList.remove("is-bad");
    if (e.target.name === "role") $$("input[name=role]", form).forEach((r) => r.classList.remove("is-bad"));
  });

  function validate() {
    $$(".is-bad", form).forEach((x) => x.classList.remove("is-bad"));
    err.textContent = "";
    if (!form.querySelector("input[name=role]:checked")) return bad(form.querySelector("input[name=role]"), "Pick the track you want to apply for.");
    if (form.name.value.trim().length < 2) return bad(form.name, "Please add your full name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.value.trim())) return bad(form.email, "That email doesn't look right.");
    if (form.phone.value.replace(/\D/g, "").length < 7) return bad(form.phone, "Please add a WhatsApp number we can reach you on.");
    const url = form.portfolio_url.value.trim();
    if (url && !/^https?:\/\/\S+\.\S+/.test(url)) return bad(form.portfolio_url, "Links should start with https://");
    const f = fileIn.files[0];
    if (!f) return bad(fileIn, "Attach your resume as a PDF.");
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") return bad(fileIn, "The resume needs to be a PDF.");
    if (f.size > MAX_MB * 1048576) return bad(fileIn, `That file is over ${MAX_MB} MB. Please upload a smaller PDF.`);
    return true;
  }

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (form.company_site.value) return;   // a bot filled the trap
    if (!validate()) return;
    btn.disabled = true; btn.setAttribute("aria-busy", "true");
    const label = btn.textContent;
    btn.textContent = "Uploading your resume…";
    try {
      const sb = await loadSupabase();
      const path = `incoming/${uuid()}.pdf`;
      const up = await sb.storage.from("resumes").upload(path, fileIn.files[0], { contentType: "application/pdf", upsert: false });
      if (up.error) throw up.error;
      btn.textContent = "Sending your application…";
      const row = {
        role: form.querySelector("input[name=role]:checked").value,
        name: form.name.value.trim(),
        email: form.email.value.trim(),
        phone: form.phone.value.trim(),
        college: form.college.value.trim(),
        grad_year: form.grad_year.value ? Number(form.grad_year.value) : null,
        months: Number(form.months.value) || 2,
        portfolio_url: form.portfolio_url.value.trim(),
        why: form.why.value.trim(),
        resume_path: path,
        source,
      };
      const { error } = await sb.from("applications").insert(row);
      if (error) throw error;
      track("generate_lead", { form_id: "internship_application", track: row.role });
      const picked = form.querySelector("input[name=role]:checked");
      $("#doneName").textContent = row.name.split(" ")[0];
      $("#doneTrack").textContent = picked.closest("label").querySelector("b").textContent;
      $("#doneEmail").textContent = row.email;
      $("#doneFile").textContent = fileIn.files[0].name;
      form.hidden = true;
      const done = $("#applyDone");
      done.hidden = false;
      done.focus({ preventScroll: true });
      goApply();
    } catch (x) {
      console.error(x);
      const msg = String((x && x.message) || "");
      err.textContent = /too many applications/i.test(msg)
        ? "You've already applied a few times today. We have your application."
        : /load/i.test(msg) || /fetch|network/i.test(msg)
          ? "Couldn't reach our server. Check your connection and try again."
          : "Something went wrong sending that. Please try again, or email your resume to vincis.contact@gmail.com.";
      btn.disabled = false; btn.removeAttribute("aria-busy");
      btn.textContent = label;
      return;
    }
  });
})();
