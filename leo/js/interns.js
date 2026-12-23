// Leo → Interns: applications from /careers/, the Colony roster, tasks and the
// review queue. Accepting an applicant creates their intern record and a
// one-time invite code; they claim it in The Colony (/colony/).
import { $, $$, esc, fmtDate, todayISO, addDays, toast, modal, confirmDialog, field, input, textarea, select } from "./ui.js";
import { hexatar } from "./views.js";
import { loadCerts, drawCerts } from "./certs.js";

export const TRACKS = {
  "data-science": "Data Science",
  "data-analytics": "Data Analytics",
  "sales-marketing": "Sales & Marketing",
  "seo": "SEO",
  "web-development": "Web Development",
};
const TRACK_OPTS = Object.entries(TRACKS);
const APP_STATUS = { new: "New", shortlisted: "Shortlisted", accepted: "Accepted", rejected: "Rejected" };
const INTERN_STATUS = { invited: "Invited", active: "Active", completed: "Completed", dropped: "Dropped" };
const TABS = [["review", "Review"], ["applications", "Applications"], ["colony", "Colony"], ["tasks", "Tasks"], ["certificates", "Certificates"]];

const tag = (status, label) => `<span class="pill pill--i-${status}">${esc(label)}</span>`;
function fail(error) {
  if (!error) return false;
  console.error(error);
  toast(error.message || "Something went wrong", "err");
  return true;
}
const daysAgo = (iso) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export async function interns(el, params, ctx) {
  const { sb } = ctx;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab : "review";

  const [apps, people, tasks, work, [certs, certSettings, certFiles]] = await Promise.all([
    sb.from("applications").select("*").order("created_at", { ascending: false }),
    sb.from("interns").select("*").order("created_at", { ascending: false }),
    sb.from("tasks").select("*").order("created_at", { ascending: false }),
    sb.from("assignments").select("*").order("updated_at", { ascending: false }),
    loadCerts(sb),
  ]);
  for (const r of [apps, people, tasks, work]) if (fail(r.error)) {
    el.innerHTML = `<div class="empty"><h2>Interns aren't set up yet</h2><p class="muted">Run <code>supabase/migrations/20261204000000_internships.sql</code> in the Supabase SQL editor, then reload.</p></div>`;
    return;
  }
  const data = { apps: apps.data, people: people.data, tasks: tasks.data, work: work.data,
    certs: certs.data, certSettings: certSettings.data,
    certSigned: (certFiles.data || []).some((f) => f.name === "signature.png") };   // certs is null until its migration has run
  const reviewCount = data.work.filter((w) => w.status === "submitted").length;
  const newCount = data.apps.filter((a) => a.status === "new").length;
  const reload = () => interns(el, { tab: currentTab }, ctx);
  let currentTab = tab;

  el.innerHTML = `
    <header class="page-head">
      <div><p class="eyebrow">${data.people.filter((p) => p.status === "active").length} active · ${newCount} new application${newCount === 1 ? "" : "s"}</p><h1>Interns</h1></div>
      <div class="actions">
        <a class="btn btn--ghost" href="/careers/" target="_blank" rel="noopener">Careers page</a>
        <button class="btn btn--gold" id="newTask">New task</button>
      </div>
    </header>
    <div class="chips">
      <div class="segmented" role="tablist" aria-label="Interns">${TABS.map(([k, l]) => `<button class="chip" role="tab" data-t="${k}">${l}${k === "review" && reviewCount ? ` <b class="count">${reviewCount}</b>` : k === "applications" && newCount ? ` <b class="count">${newCount}</b>` : ""}</button>`).join("")}</div>
      <input class="search" type="search" placeholder="Search" aria-label="Search">
    </div>
    <section class="card" id="pane"></section>`;

  const pane = $("#pane", el), search = $(".search", el);
  const draw = () => {
    $$(".chip", el).forEach((c) => {
      c.classList.toggle("is-on", c.dataset.t === currentTab);
      c.setAttribute("aria-selected", String(c.dataset.t === currentTab));
    });
    const q = search.value.trim().toLowerCase();
    if (currentTab === "applications") drawApps(pane, data, q, ctx, reload);
    else if (currentTab === "colony") drawColony(pane, data, q, ctx, reload);
    else if (currentTab === "tasks") drawTasks(pane, data, q, ctx, reload);
    else if (currentTab === "certificates") drawCerts(pane, data, q, { ...ctx, tracks: TRACKS }, reload);
    else drawReview(pane, data, q, ctx, reload);
  };
  $$(".chip", el).forEach((c) => c.addEventListener("click", () => {
    currentTab = c.dataset.t;
    history.replaceState(null, "", `#/interns?tab=${currentTab}`);
    draw();
  }));
  search.addEventListener("input", draw);
  $("#newTask", el).addEventListener("click", () => openTaskModal(ctx, data, reload));
  draw();
}

// ---------------------------------------------------------------- Applications
function drawApps(pane, data, q, ctx, reload) {
  const rows = data.apps.filter((a) => !q || [a.name, a.email, a.phone, a.college, TRACKS[a.role]].join(" ").toLowerCase().includes(q));
  if (!rows.length) { pane.innerHTML = `<div class="empty"><p class="muted">${q ? "No application matches that." : "No applications yet. Share vincisglobal.com/careers/ to get the first ones."}</p></div>`; return; }
  pane.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Applicant</th><th>Track</th><th>College</th><th>Applied</th><th>Status</th></tr></thead>
      <tbody>${rows.map((a) => `
        <tr class="clickable" data-id="${a.id}">
          <td><span class="who">${hexatar(a.name)}<span><b>${esc(a.name)}</b><small class="sub">${esc(a.email)}</small></span></span></td>
          <td>${esc(TRACKS[a.role] || a.role)}</td>
          <td>${esc(a.college || "—")}${a.grad_year ? `<small class="sub">${a.grad_year}</small>` : ""}</td>
          <td>${daysAgo(a.created_at)}</td>
          <td>${tag(a.status, APP_STATUS[a.status])}</td>
        </tr>`).join("")}</tbody>
    </table></div>`;
  $$("tr[data-id]", pane).forEach((tr) => tr.addEventListener("click", () => openApplication(ctx, data.apps.find((a) => a.id === tr.dataset.id), data, reload)));
}

async function openResume(sb, path) {
  const w = window.open("", "_blank");   // open now, inside the click, so pop-up blockers allow it
  const { data, error } = await sb.storage.from("resumes").createSignedUrl(path, 120);
  if (fail(error)) { w?.close(); return; }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}

function openApplication(ctx, a, data, reload) {
  const { sb } = ctx;
  const joined = data.people.find((p) => p.application_id === a.id);
  const info = [
    ["Track", TRACKS[a.role]], ["Email", a.email], ["WhatsApp", a.phone], ["College", a.college],
    ["Graduates", a.grad_year], ["Duration", `${a.months} month${a.months > 1 ? "s" : ""}`],
    ["Portfolio", a.portfolio_url], ["Why this track", a.why], ["Came from", a.source], ["Applied", fmtDate(a.created_at.slice(0, 10))],
  ].filter(([, v]) => v);
  const dlg = modal({
    title: a.name,
    submitLabel: "Save",
    body: `
      <dl class="info info--modal">${info.map(([k, v]) => `<dt>${k}</dt><dd>${k === "Portfolio" && /^https?:\/\//.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>` : esc(v).replace(/\n/g, "<br>")}</dd>`).join("")}</dl>
      <div class="intern-actions">
        <button type="button" class="btn btn--ghost" data-resume>Open resume (PDF)</button>
        ${joined ? `<span class="muted">Joined the Colony as ${esc(joined.name)}</span>` : `<button type="button" class="btn btn--gold" data-accept>Accept into the Colony</button>`}
      </div>
      <div class="grid">
        ${field("Status", select("status", Object.entries(APP_STATUS), a.status))}
        ${field("Notes (only you see these)", textarea("notes", a.notes, 'rows="3"'), { full: true })}
      </div>`,
    danger: { label: "Delete", onClick: async () => {
      if (!(await confirmDialog(`Delete ${a.name}'s application and resume?`))) return false;
      await sb.storage.from("resumes").remove([a.resume_path]);
      const { error } = await sb.from("applications").delete().eq("id", a.id);
      if (fail(error)) return false;
      toast("Application deleted"); reload(); return true;
    } },
    onSubmit: async (f) => {
      const { error } = await sb.from("applications").update({ status: f.status, notes: f.notes }).eq("id", a.id);
      if (fail(error)) return true;
      toast("Saved"); reload();
    },
  });
  $("[data-resume]", dlg).addEventListener("click", () => openResume(sb, a.resume_path));
  $("[data-accept]", dlg)?.addEventListener("click", async () => {
    const start = todayISO();
    const { data: intern, error } = await sb.from("interns").insert({
      application_id: a.id, name: a.name, email: a.email, phone: a.phone, role: a.role,
      start_date: start, end_date: addDays(start, 30 * a.months), status: "invited",
    }).select().single();
    if (fail(error)) return;
    await sb.from("applications").update({ status: "accepted" }).eq("id", a.id);
    dlg.close(); dlg.remove();
    await showInvite(ctx, intern);
    reload();
  });
}

// Shows a fresh invite code once, with a ready-to-send message.
async function showInvite(ctx, intern) {
  const { data: code, error } = await ctx.sb.rpc("intern_invite", { p_intern: intern.id });
  if (fail(error)) return;
  const first = intern.name.split(" ")[0];
  const link = `${location.origin}/colony/`;
  const msg = `Hi ${first}, welcome to Vincisglobal internship (${TRACKS[intern.role]})!\n\nJoin The Colony, our intern portal, here: ${link}\n1. Tap "Join with invite"\n2. Use this email: ${intern.email}\n3. Choose a password\n4. Enter your invite code: ${code}\n\nThe code works once and expires in 14 days. See you inside!`;
  const dlg = modal({
    title: `Invite ${intern.name}`,
    submitLabel: "Done",
    body: `
      <p class="muted">Send this to ${esc(first)} on WhatsApp or email. The code is shown only now; you can always issue a new one from the Colony tab.</p>
      <p class="invite-code">${esc(code)}</p>
      <textarea class="invite-msg" rows="9" readonly>${esc(msg)}</textarea>
      <button type="button" class="btn btn--gold" data-copy>Copy message</button>`,
    onSubmit: async () => {},
  });
  $("[data-copy]", dlg).addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(msg); toast("Message copied"); }
    catch { $(".invite-msg", dlg).select(); document.execCommand("copy"); toast("Message copied"); }
  });
}

// ---------------------------------------------------------------- Colony roster
function stats(data, intern) {
  const mine = data.work.filter((w) => w.intern_id === intern.id);
  return {
    open: mine.filter((w) => w.status === "todo" || w.status === "changes").length,
    review: mine.filter((w) => w.status === "submitted").length,
    done: mine.filter((w) => w.status === "approved").length,
    honey: mine.reduce((s, w) => s + (w.awarded || 0), 0),
  };
}

function drawColony(pane, data, q, ctx, reload) {
  const rows = data.people.filter((p) => !q || [p.name, p.email, TRACKS[p.role]].join(" ").toLowerCase().includes(q));
  if (!rows.length) { pane.innerHTML = `<div class="empty"><p class="muted">${q ? "Nobody by that name." : "The Colony is empty. Accept an application to invite your first intern."}</p></div>`; return; }
  pane.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Intern</th><th>Track</th><th>Dates</th><th class="num">Tasks done</th><th>Status</th></tr></thead>
      <tbody>${rows.map((p) => { const s = stats(data, p); return `
        <tr class="clickable" data-id="${p.id}">
          <td><span class="who">${hexatar(p.name)}<span><b>${esc(p.name)}</b><small class="sub">${p.user_id ? esc(p.email) : "Hasn't joined yet"}</small></span></span></td>
          <td>${esc(TRACKS[p.role])}</td>
          <td>${fmtDate(p.start_date)}${p.end_date ? `<small class="sub">to ${fmtDate(p.end_date)}</small>` : ""}</td>
          <td class="num">${s.done}${s.review ? `<small class="sub">${s.review} in review</small>` : ""}</td>
          <td>${tag(p.status, INTERN_STATUS[p.status])}</td>
        </tr>`; }).join("")}</tbody>
    </table></div>`;
  $$("tr[data-id]", pane).forEach((tr) => tr.addEventListener("click", () => openIntern(ctx, data.people.find((p) => p.id === tr.dataset.id), data, reload)));
}

function openIntern(ctx, p, data, reload) {
  const { sb } = ctx;
  const s = stats(data, p);
  const dlg = modal({
    title: p.name,
    body: `
      <div class="intern-kpis">
        <div><b>${s.done}</b><small>approved</small></div>
        <div><b>${s.review}</b><small>in review</small></div>
        <div><b>${s.open}</b><small>open</small></div>
        <div><b>${s.honey}</b><small>task honey</small></div>
      </div>
      <div class="intern-actions">
        ${p.user_id ? `<span class="muted">Joined the Colony · ${esc(p.email)}</span>` : `<button type="button" class="btn btn--gold" data-invite>New invite code</button>`}
        <button type="button" class="btn btn--ghost" data-bonus>Award bonus honey</button>
      </div>
      <div class="grid">
        ${field("Name", input("name", p.name, "required"))}
        ${field("Track", select("role", TRACK_OPTS, p.role))}
        ${field("Email", input("email", p.email, 'type="email" required' + (p.user_id ? " readonly" : "")), { hint: p.user_id ? "Linked to their Colony login" : "Must match the email they sign up with" })}
        ${field("WhatsApp", input("phone", p.phone, 'type="tel"'))}
        ${field("Start", input("start_date", p.start_date, 'type="date"'))}
        ${field("End", input("end_date", p.end_date || "", 'type="date"'))}
        ${field("Status", select("status", Object.entries(INTERN_STATUS), p.status), { hint: "Completed keeps their Colony; Dropped locks it" })}
        ${field("Notes (only you see these)", textarea("notes", p.notes, 'rows="2"'), { full: true })}
      </div>`,
    danger: { label: "Remove", onClick: async () => {
      if (!(await confirmDialog(`Remove ${p.name} from the Colony? Their tasks and honey are deleted too.`))) return false;
      const { error } = await sb.from("interns").delete().eq("id", p.id);
      if (fail(error)) return false;
      toast("Intern removed"); reload(); return true;
    } },
    onSubmit: async (f) => {
      const row = { name: f.name, role: f.role, phone: f.phone, start_date: f.start_date || todayISO(), end_date: f.end_date || null, status: f.status, notes: f.notes };
      if (!p.user_id) row.email = f.email;
      const { error } = await sb.from("interns").update(row).eq("id", p.id);
      if (fail(error)) return true;
      toast("Saved"); reload();
    },
  });
  $("[data-invite]", dlg)?.addEventListener("click", async () => { dlg.close(); dlg.remove(); await showInvite(ctx, p); });
  $("[data-bonus]", dlg).addEventListener("click", () => {
    modal({
      title: `Bonus honey for ${p.name.split(" ")[0]}`,
      submitLabel: "Award",
      body: `<div class="grid">${field("Honey", input("amount", 50, 'type="number" min="1" max="1000" required'))}${field("Why", input("reason", "", 'required maxlength="120" placeholder="Great client call"'))}</div>`,
      onSubmit: async (f) => {
        const { error } = await sb.from("points_log").insert({ intern_id: p.id, amount: f.amount, reason: "Bonus: " + f.reason });
        if (fail(error)) return true;
        toast(`+${f.amount} honey for ${p.name.split(" ")[0]}`);
      },
    });
  });
}

// ---------------------------------------------------------------- Tasks
function drawTasks(pane, data, q, ctx, reload) {
  const rows = data.tasks.filter((t) => !q || [t.title, t.brief, TRACKS[t.role]].join(" ").toLowerCase().includes(q));
  if (!rows.length) { pane.innerHTML = `<div class="empty"><p class="muted">${q ? "No task matches that." : "No tasks yet. Use New task to give the colony something to build."}</p></div>`; return; }
  pane.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>Task</th><th>For</th><th>Due</th><th class="num">Honey</th><th>Progress</th></tr></thead>
      <tbody>${rows.map((t) => {
        const w = data.work.filter((x) => x.task_id === t.id);
        const done = w.filter((x) => x.status === "approved").length;
        return `
        <tr class="clickable" data-id="${t.id}">
          <td><b>${esc(t.title)}</b>${t.brief ? `<small class="sub">${esc(t.brief.slice(0, 90))}${t.brief.length > 90 ? "…" : ""}</small>` : ""}</td>
          <td>${t.role ? esc(TRACKS[t.role]) : "Chosen interns"}</td>
          <td>${fmtDate(t.due_date)}</td>
          <td class="num">${t.points}</td>
          <td><span class="meter" style="--p:${w.length ? done / w.length : 0}"><i></i></span><small class="sub">${done}/${w.length} approved</small></td>
        </tr>`; }).join("")}</tbody>
    </table></div>`;
  $$("tr[data-id]", pane).forEach((tr) => tr.addEventListener("click", () => openTaskModal(ctx, data, reload, data.tasks.find((t) => t.id === tr.dataset.id))));
}

function openTaskModal(ctx, data, reload, task) {
  const { sb } = ctx;
  const live = data.people.filter((p) => p.status === "active" || p.status === "invited");
  const assigned = new Set(task ? data.work.filter((w) => w.task_id === task.id).map((w) => w.intern_id) : []);
  const dlg = modal({
    title: task ? "Edit task" : "New task",
    submitLabel: task ? "Save" : "Assign task",
    body: `
      <div class="grid">
        ${field("Title *", input("title", task?.title, 'required maxlength="160" placeholder="Keyword map for a dental clinic"'), { full: true })}
        ${field("Brief", textarea("brief", task?.brief, 'rows="5" placeholder="What to do, what good looks like, what to hand in"'), { full: true })}
        ${field("Resource link", input("resource_url", task?.resource_url, 'type="url" placeholder="https://"'), { full: true })}
        ${field("Honey for approval", input("points", task?.points ?? 100, 'type="number" min="0" max="1000"'), { hint: "+20% if delivered on time" })}
        ${field("Due date", input("due_date", task?.due_date || addDays(todayISO(), 5), 'type="date"'))}
      </div>
      <p class="field__label assign-label">Assign to</p>
      <div class="assign">
        <div class="assign__tracks">${TRACK_OPTS.map(([k, l]) => `<button type="button" class="btn btn--sm btn--ghost" data-track="${k}">All ${esc(l)}</button>`).join("")}</div>
        ${live.length ? `<div class="assign__list">${live.map((p) => `
          <label class="assign__who"><input type="checkbox" name="who_${p.id}" data-role="${p.role}"${assigned.has(p.id) ? " checked disabled" : ""}><span>${hexatar(p.name)}<b>${esc(p.name)}</b><small>${esc(TRACKS[p.role])}</small></span></label>`).join("")}</div>`
          : `<p class="muted">No active interns yet. Save the task now and assign it once someone joins.</p>`}
      </div>`,
    danger: task ? { label: "Delete task", onClick: async () => {
      if (!(await confirmDialog(`Delete "${task.title}" for everyone it's assigned to?`))) return false;
      const { error } = await sb.from("tasks").delete().eq("id", task.id);
      if (fail(error)) return false;
      toast("Task deleted"); reload(); return true;
    } } : null,
    onSubmit: async (f) => {
      const who = live.filter((p) => f["who_" + p.id] && !assigned.has(p.id)).map((p) => p.id);
      const roles = new Set(who.map((id) => live.find((p) => p.id === id).role));
      const row = {
        title: f.title, brief: f.brief, resource_url: f.resource_url, points: f.points ?? 100, due_date: f.due_date || null,
        role: task ? task.role : roles.size === 1 ? [...roles][0] : null,   // a label only; access comes from assignments
      };
      const q = task ? sb.from("tasks").update(row).eq("id", task.id).select().single() : sb.from("tasks").insert(row).select().single();
      const { data: saved, error } = await q;
      if (fail(error)) return true;
      if (who.length) {
        const { error: e2 } = await sb.from("assignments").insert(who.map((id) => ({ task_id: saved.id, intern_id: id, due_date: saved.due_date })));
        if (fail(e2)) return true;
      }
      if (task && row.due_date !== task.due_date) {
        await sb.from("assignments").update({ due_date: row.due_date }).eq("task_id", task.id).in("status", ["todo", "changes"]);
      }
      toast(who.length ? `Assigned to ${who.length} intern${who.length > 1 ? "s" : ""}` : task ? "Task saved" : "Task saved, not assigned yet");
      reload();
    },
  });
  $$("[data-track]", dlg).forEach((b) => b.addEventListener("click", () => {
    $$(`input[data-role="${b.dataset.track}"]:not(:disabled)`, dlg).forEach((c) => (c.checked = true));
  }));
}

// ---------------------------------------------------------------- Review queue
function drawReview(pane, data, q, ctx, reload) {
  const person = (id) => data.people.find((p) => p.id === id) || { name: "?" };
  const taskOf = (id) => data.tasks.find((t) => t.id === id) || { title: "?" };
  const rows = data.work.filter((w) => w.status === "submitted")
    .filter((w) => !q || [person(w.intern_id).name, taskOf(w.task_id).title].join(" ").toLowerCase().includes(q))
    .sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at));
  if (!rows.length) { pane.innerHTML = `<div class="empty"><p class="muted">Nothing waiting for review. The colony is all caught up.</p></div>`; return; }
  pane.innerHTML = `
    <ul class="review">${rows.map((w) => {
      const p = person(w.intern_id), t = taskOf(w.task_id);
      const late = w.due_date && w.submitted_at.slice(0, 10) > w.due_date;
      return `
      <li class="review__item" data-id="${w.id}">
        <div class="review__who">${hexatar(p.name)}<span><b>${esc(p.name)}</b><small class="sub">${esc(TRACKS[p.role] || "")} · ${daysAgo(w.submitted_at)}${late ? ' · <span class="late">late</span>' : ""}</small></span></div>
        <p class="review__task">${esc(t.title)}</p>
        ${w.submission_note ? `<p class="review__note">${esc(w.submission_note)}</p>` : ""}
        <div class="review__links">
          ${w.submission_url ? `<a class="btn btn--sm btn--ghost" href="${esc(w.submission_url)}" target="_blank" rel="noopener noreferrer">Open link</a>` : ""}
          ${w.submission_file ? `<button class="btn btn--sm btn--ghost" data-file="${esc(w.submission_file)}">Open file</button>` : ""}
          <span class="spacer"></span>
          <button class="btn btn--sm btn--ghost" data-changes>Ask for changes</button>
          <button class="btn btn--sm btn--gold" data-approve>Approve</button>
        </div>
      </li>`; }).join("")}</ul>`;

  $$("[data-file]", pane).forEach((b) => b.addEventListener("click", async () => {
    const w = window.open("", "_blank");
    const { data: s, error } = await ctx.sb.storage.from("submissions").createSignedUrl(b.dataset.file, 300);
    if (fail(error)) { w?.close(); return; }
    if (w) w.location = s.signedUrl; else location.href = s.signedUrl;
  }));
  $$(".review__item", pane).forEach((li) => {
    const w = data.work.find((x) => x.id === li.dataset.id);
    const t = taskOf(w.task_id), p = person(w.intern_id);
    const onTime = w.due_date && w.submitted_at.slice(0, 10) <= w.due_date;
    $("[data-approve]", li).addEventListener("click", () => modal({
      title: `Approve ${p.name.split(" ")[0]}'s work`,
      submitLabel: "Approve",
      body: `<div class="grid">
        ${field("Honey", input("points", t.points, 'type="number" min="0" max="1000"'), { hint: onTime ? "On time: they also get +20% automatically" : "Delivered after the due date" })}
        ${field("Feedback (they see this)", textarea("feedback", "", 'rows="3" placeholder="What was great, what to push further"'), { full: true })}
      </div>`,
      onSubmit: async (f) => {
        const { error } = await ctx.sb.rpc("intern_review", { p_assignment: w.id, p_decision: "approved", p_feedback: f.feedback, p_points: f.points ?? t.points });
        if (fail(error)) return true;
        toast(`Approved. Honey on its way to ${p.name.split(" ")[0]}`); reload();
      },
    }));
    $("[data-changes]", li).addEventListener("click", () => modal({
      title: "Ask for changes",
      submitLabel: "Send back",
      body: field("What should they change? (they see this)", textarea("feedback", "", 'rows="4" required'), { full: true }),
      onSubmit: async (f) => {
        const { error } = await ctx.sb.rpc("intern_review", { p_assignment: w.id, p_decision: "changes", p_feedback: f.feedback, p_points: 0 });
        if (fail(error)) return true;
        toast("Sent back with your notes"); reload();
      },
    }));
  });
}
