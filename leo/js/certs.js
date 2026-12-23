// Leo → Interns → Certificates: issue, edit, search, revoke and print.
// The database picks the certificate ID and enforces who may do any of this.
import { $, $$, esc, fmtDate, todayISO, toast, modal, confirmDialog, field, input, textarea, select } from "./ui.js";
import { hexatar } from "./views.js";
import { buildCertificate, pdfName, printable, VERIFY_BASE } from "./cert-pdf.js";

const BUCKET = "certificates";
const UDYAM = /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/;
const STATUS = { valid: ["accepted", "Valid"], revoked: ["rejected", "Revoked"] };
const statusTag = (s) => `<span class="pill pill--i-${STATUS[s][0]}">${STATUS[s][1]}</span>`;
function fail(error) {
  if (!error) return false;
  console.error(error);
  toast(error.message || "Something went wrong", "err");
  return true;
}

// Both resolve to { data, error }; Interns loads them with everything else.
export const loadCerts = (sb) => Promise.all([
  sb.from("certificates").select("*").order("created_at", { ascending: false }),
  sb.from("certificate_settings").select("*").eq("id", 1).maybeSingle(),
]);

export function drawCerts(pane, data, q, ctx, reload) {
  if (!data.certs) {
    pane.innerHTML = `<div class="empty"><h2>Certificates aren't set up yet</h2><p class="muted">Run <code>supabase/migrations/20261223000000_certificates.sql</code> in the Supabase SQL editor, then reload.</p></div>`;
    return;
  }
  const set = data.certSettings || {};
  const missing = [!set.background_path && "your blank certificate", !set.udyam_no && "your Udyam number"].filter(Boolean);
  const rows = data.certs.filter((c) => !q || [c.full_name, c.code, c.register_no, c.college, c.role, c.project].join(" ").toLowerCase().includes(q));
  pane.innerHTML = `
    <div class="cert-bar">
      <p class="muted">${missing.length ? `To print certificates, add ${missing.join(" and ")}.` : `${data.certs.length} issued`}</p>
      <button class="btn btn--sm btn--ghost" data-setup>Certificate setup</button>
      <button class="btn btn--sm btn--gold" data-new>New certificate</button>
    </div>
    ${rows.length ? `
    <div class="table-wrap"><table class="table table--certs">
      <thead><tr><th>Intern</th><th>Certificate ID</th><th>Role</th><th>Issued</th><th>Status</th></tr></thead>
      <tbody>${rows.map((c) => `
        <tr class="clickable" data-id="${c.id}">
          <td><span class="who">${hexatar(c.full_name)}<span><b>${esc(c.full_name)}</b><small class="sub">${esc(c.college)}</small></span></span></td>
          <td class="cert-code">${esc(c.code)}</td>
          <td>${esc(c.role)}<small class="sub">${esc(c.project)}</small></td>
          <td>${fmtDate(c.issue_date)}</td>
          <td>${statusTag(c.status)}</td>
        </tr>`).join("")}</tbody>
    </table></div>` : `<div class="empty"><p class="muted">${q ? "No certificate matches that." : "No certificates yet."}</p></div>`}`;
  $("[data-setup]", pane).addEventListener("click", () => openSetup(ctx, set, reload));
  $("[data-new]", pane).addEventListener("click", () => openCert(ctx, null, data, reload));
  $$("tr[data-id]", pane).forEach((tr) => tr.addEventListener("click", () => openCert(ctx, data.certs.find((c) => c.id === tr.dataset.id), data, reload)));
}

async function getBackground(sb, set) {
  if (!set.background_path) throw new Error("Add your blank certificate in Certificate setup first.");
  const { data, error } = await sb.storage.from(BUCKET).download(set.background_path);
  if (error) throw new Error("Couldn't open the blank certificate. Upload it again in Certificate setup.");
  return data;
}

async function download(btn, ctx, cert, set) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Preparing…";
  try {
    if (!set.udyam_no) throw new Error("Add your Udyam number in Certificate setup first.");
    const pdf = await buildCertificate(cert, { background: await getBackground(ctx.sb, set), udyam: set.udyam_no, logo: set.show_logo !== false });
    pdf.save(pdfName(cert));
  } catch (e) {
    fail(e);
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

function openCert(ctx, c, data, reload) {
  const { sb } = ctx;
  const tracks = ctx.tracks || {};
  const link = c && VERIFY_BASE + c.code;
  const revoked = c?.status === "revoked";
  const dlg = modal({
    title: c ? c.code : "New certificate",
    submitLabel: c ? "Save" : "Issue certificate",
    body: `
      ${c ? `
      <div class="intern-actions">
        ${revoked ? `${statusTag("revoked")}<span class="muted">Since ${fmtDate(c.revoked_at?.slice(0, 10))}. The public page says it's revoked.</span>` : `
        <button type="button" class="btn btn--gold" data-pdf>Download PDF</button>
        <button type="button" class="btn btn--ghost" data-copy>Copy verify link</button>`}
        <a class="btn btn--ghost" href="${esc(link)}" target="_blank" rel="noopener">Open public page</a>
      </div>` : ""}
      <div class="grid">
        ${!c && data.people.length ? field("Fill from an intern", select("intern_id", [["", "Type the details myself"], ...data.people.map((p) => [p.id, `${p.name} · ${tracks[p.role] || p.role}`])], ""), { full: true }) : ""}
        ${field("Full name *", input("full_name", c?.full_name, 'required minlength="2" maxlength="120" autocomplete="off"'))}
        ${field("Register number", input("register_no", c?.register_no, 'maxlength="60" autocomplete="off"'), { hint: "Printed on the PDF, never shown on the public page" })}
        ${field("College *", input("college", c?.college, 'required minlength="2" maxlength="200"'), { full: true })}
        ${field("Role *", input("role", c?.role, 'required minlength="2" maxlength="100" placeholder="SEO Intern"'))}
        ${field("Project *", input("project", c?.project, 'required minlength="2" maxlength="160"'))}
        ${field("Key work done", textarea("work_done", c?.work_done, 'rows="3" maxlength="400"'), { full: true, hint: "Printed on the PDF, never shown on the public page" })}
        ${field("Start date *", input("start_date", c?.start_date, 'type="date" required'))}
        ${field("End date *", input("end_date", c?.end_date, 'type="date" required'))}
        ${field("Issue date *", input("issue_date", c?.issue_date || todayISO(), 'type="date" required'))}
      </div>`,
    danger: !c ? null : revoked ? { label: "Restore", onClick: () => setStatus("valid") } : { label: "Revoke", onClick: () => setStatus("revoked") },
    onSubmit: async (f) => {
      if (f.end_date <= f.start_date) { form.end_date.focus(); toast("The end date must be after the start date.", "err"); return true; }
      if (!printable(Object.values(f).join(" "))) { toast("Certificates print in English letters only. Please retype the details that use another script.", "err"); return true; }
      if (!f.intern_id) delete f.intern_id;
      const query = c ? sb.from("certificates").update(f).eq("id", c.id) : sb.from("certificates").insert(f);
      const { data: saved, error } = await query.select().single();
      if (fail(error)) return true;
      toast(c ? "Saved. Send the intern a fresh PDF if the details changed." : `Issued ${saved.code}`);
      await reload();
      if (!c) setTimeout(() => openCert(ctx, saved, data, reload));   // straight on to Download PDF
    },
  });
  const form = $("form", dlg);

  async function setStatus(status) {
    const ask = status === "revoked"
      ? [`Revoke ${c.full_name}'s certificate? Anyone who checks it will see that it has been revoked.`, "Revoke"]
      : [`Restore ${c.full_name}'s certificate? The public page will show it as verified again.`, "Restore"];
    if (!(await confirmDialog(ask[0], { confirmLabel: ask[1], danger: status === "revoked" }))) return false;
    const { error } = await sb.from("certificates").update({ status }).eq("id", c.id).select().single();
    if (fail(error)) return false;
    toast(status === "revoked" ? "Certificate revoked" : "Certificate restored");
    reload();
    return true;
  }

  form.elements.intern_id?.addEventListener("change", (e) => {
    const p = data.people.find((x) => x.id === e.target.value);
    if (!p) return;
    const app = data.apps.find((a) => a.id === p.application_id);
    form.full_name.value = p.name;
    form.role.value = `${tracks[p.role] || p.role} Intern`;
    form.college.value = app?.college || "";
    form.start_date.value = p.start_date || "";
    form.end_date.value = p.end_date || "";
  });
  $("[data-pdf]", dlg)?.addEventListener("click", (e) => {
    // Never print something that isn't what the public page will confirm.
    const names = ["full_name", "register_no", "college", "role", "project", "work_done", "start_date", "end_date", "issue_date"];
    if (names.some((n) => form.elements[n].value.trim() !== (c[n] || ""))) return toast("Save your changes first, then download.", "warn");
    download(e.currentTarget, ctx, c, data.certSettings || {});
  });
  $("[data-copy]", dlg)?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch { toast(link); }
  });
}

// ---------------------------------------------------------------- Setup
function openSetup(ctx, set, reload) {
  const { sb } = ctx;
  const dlg = modal({
    title: "Certificate setup",
    body: `
      <div class="grid">
        ${field("Udyam registration number", input("udyam_no", set.udyam_no, 'placeholder="UDYAM-TN-00-0000000" maxlength="19" autocomplete="off" style="text-transform:uppercase"'), { full: true })}
        ${field("Blank certificate (PNG or JPG)", `<input type="file" name="file" accept="image/png,image/jpeg">`, { full: true, hint: set.background_path ? "Already added. Choose a file only to replace it." : "A4 landscape, ideally 3508 × 2480 px. It stays private." })}
        ${field("Vincisglobal logo", select("show_logo", [["yes", "Add it at the top centre"], ["no", "Leave it out"]], set.show_logo === false ? "no" : "yes"), { full: true, hint: "Leave it out if your blank certificate already has the logo." })}
      </div>
      ${set.background_path ? `<div class="intern-actions"><button type="button" class="btn btn--ghost" data-sample>Download a sample</button></div>` : ""}`,
    onSubmit: async (f) => {
      const row = { udyam_no: f.udyam_no.toUpperCase(), show_logo: f.show_logo === "yes" };
      if (row.udyam_no && !UDYAM.test(row.udyam_no)) { toast("A Udyam number looks like UDYAM-TN-00-0000000.", "err"); return true; }
      const file = $("input[type=file]", dlg).files[0];
      if (file) {
        const problem = await checkImage(file);
        if (problem) { toast(problem, "err"); return true; }
        const path = `blank-${crypto.randomUUID()}.${file.type === "image/png" ? "png" : "jpg"}`;
        const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type });
        if (fail(up.error)) return true;
        row.background_path = path;
      }
      const { error } = await sb.from("certificate_settings").update(row).eq("id", 1).select().single();
      if (fail(error)) return true;
      if (file && set.background_path) await sb.storage.from(BUCKET).remove([set.background_path]);
      toast("Saved"); reload();
    },
  });
  $("[data-sample]", dlg)?.addEventListener("click", (e) => download(e.currentTarget, ctx, {
    code: "VG-INT-SAMPLE", full_name: "Sample Name", register_no: "000000", college: "Sample College of Engineering, Chennai",
    role: "Web Development Intern", project: "a sample project", work_done: "This is a sample to check where the text sits. It is not a valid certificate.",
    start_date: todayISO().slice(0, 8) + "01", end_date: todayISO().slice(0, 8) + "28", issue_date: todayISO(),
  }, { ...set, udyam_no: set.udyam_no || "UDYAM-XX-00-0000000" }));
}

async function checkImage(file) {
  if (!["image/png", "image/jpeg"].includes(file.type)) return "The blank certificate needs to be a PNG or JPG.";
  if (file.size > 15 * 1048576) return "That image is over 15 MB. Please export a smaller one.";
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return "That image couldn't be opened."; }
  const { width: w, height: h } = bmp;
  bmp.close();
  if (Math.abs(w / h - 297 / 210) > 0.03) return `That image is ${w} × ${h}. It needs to be A4 landscape, such as 3508 × 2480.`;
  if (w < 1754) return `That image is ${w} px wide, too small to print sharply. Use at least 1754 px, ideally 3508.`;
  return "";
}
