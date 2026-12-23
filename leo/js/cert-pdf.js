// Internship certificate → A4 landscape PDF with real (selectable) text and a
// vector QR code. The design is drawn here; the founder's signature is not in
// this public file: it comes from private storage (Leo → Certificate setup).
// The PDF engine and fonts load only when a certificate is first downloaded.

const fmtDate = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

// Always the live site, so a PDF made anywhere still scans to the right page.
export const VERIFY_BASE = "https://vincisglobal.com/verify/";

// Where things go on the page, in millimetres (A4 landscape is 297 × 210).
export const LAYOUT = {
  logo: { x: 148.5, y: 18, width: 21 },                   // centred on x, top edge at y
  brand: 43.5, title: 60.5,                                  // baselines of the heading lines
  body: { x: 148.5, width: 205, top: 69, bottom: 149 },   // the centred text block
  sign: { x: 148.5, line: 178, width: 46, height: 23 },   // signature sits on the line
  qr: { x: 243, y: 161, size: 26 },                       // top-left corner and size
  meta: { x: 28, y: 168, width: 92 },                     // issue date, ID, Udyam number
};
const INK = [26, 26, 26], SOFT = [77, 70, 53], GOLD = [116, 91, 0], FOIL = [197, 160, 40], PAPER = [255, 253, 247];
const MM = 25.4 / 72;   // one point in millimetres

// The embedded fonts cover English and other Latin letters only.
export const printable = (s) => /^[\u0020-\u024F\u1E00-\u1EFF\u2010-\u2026\u20B9\s]*$/.test(s || "");

let engine;
function loadEngine() {
  engine ||= (async () => {
    if (!window.jspdf) await new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = new URL("../vendor/jspdf.umd.min.js", import.meta.url).href;
      s.onload = ok;
      s.onerror = () => no(new Error("The PDF engine didn't load. Check your connection and try again."));
      document.head.appendChild(s);
    });
    const files = [["InterTight-Bold.ttf", "Display"], ["Manrope-Medium.ttf", "Body"], ["Manrope-Bold.ttf", "Strong"]];
    return Promise.all(files.map(async ([file, name]) => {
      const r = await fetch(new URL("../vendor/fonts/" + file, import.meta.url));
      if (!r.ok) throw new Error("The certificate fonts didn't load. Try again.");
      return { file, name, data: await base64(await r.blob()) };
    }));
  })();
  engine.catch(() => { engine = null; });   // let the next click retry
  return engine;
}
const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(",")[1]);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

// PNG data with its transparency kept, so it sits cleanly on the paper colour.
async function toPng(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  c.getContext("2d").drawImage(bmp, 0, 0);
  bmp.close();
  return { data: c.toDataURL("image/png"), ratio: c.height / c.width };
}
async function loadLogo() {
  const r = await fetch(new URL("../../images/brand/bee-400.webp", import.meta.url));
  if (!r.ok) throw new Error("The logo didn't load. Try again.");
  return toPng(await r.blob());
}

// Paper, frame, heading and signature: everything that is the same each time.
function drawDesign(pdf, bee, sig) {
  pdf.setFillColor(...PAPER); pdf.rect(0, 0, 297, 210, "F");
  pdf.setDrawColor(...FOIL);
  pdf.setLineWidth(1.1); pdf.rect(9, 9, 279, 192);
  pdf.setLineWidth(0.25); pdf.rect(11.5, 11.5, 274, 187);

  const { logo, sign } = LAYOUT;
  pdf.addImage(bee.data, "PNG", logo.x - logo.width / 2, logo.y, logo.width, logo.width * bee.ratio);
  pdf.setFont("Display", "normal"); pdf.setFontSize(15);
  const w1 = pdf.getTextWidth("Vincis"), left = logo.x - (w1 + pdf.getTextWidth("global")) / 2;
  pdf.setTextColor(...INK); pdf.text("Vincis", left, LAYOUT.brand);
  pdf.setTextColor(...FOIL); pdf.text("global", left + w1, LAYOUT.brand);
  pdf.setFontSize(34); pdf.setTextColor(...INK);
  pdf.text("Certificate of Internship", logo.x, LAYOUT.title, { align: "center" });

  const w = Math.min(sign.width, sign.height / sig.ratio), h = w * sig.ratio;
  pdf.addImage(sig.data, "PNG", sign.x - w / 2, sign.line - h - 0.5, w, h);
  pdf.setDrawColor(...INK); pdf.setLineWidth(0.25); pdf.line(sign.x - 32, sign.line, sign.x + 32, sign.line);
  pdf.setFont("Strong", "normal"); pdf.setFontSize(10.5);
  pdf.text("Sathyanarayana D", sign.x, sign.line + 5.2, { align: "center" });
  pdf.setFont("Body", "normal"); pdf.setFontSize(9); pdf.setTextColor(...SOFT);
  pdf.text("Founder, Vincisglobal", sign.x, sign.line + 9.8, { align: "center" });
}

// Shrinks a line from `max` to `min` points to fit; below that it wraps.
function fit(pdf, text, font, max, min, width) {
  let size = max;
  pdf.setFont(font, "normal");
  for (; size > min; size -= 0.5) {
    pdf.setFontSize(size);
    if (pdf.getTextWidth(text) <= width) break;
  }
  pdf.setFontSize(size);
  return { font, size, lines: pdf.splitTextToSize(text, width) };
}
const wrap = (pdf, text, font, size, width) => {
  pdf.setFont(font, "normal"); pdf.setFontSize(size);
  return { font, size, lines: pdf.splitTextToSize(text, width) };
};

function bodyBlocks(pdf, c, k) {
  const w = LAYOUT.body.width;
  const who = [c.register_no && `Register No. ${c.register_no}`, c.college].filter(Boolean).join("  ·  ");
  return [
    { ...wrap(pdf, "This is to certify that", "Body", 12 * k, w), color: SOFT, lead: 1.35, after: 2.5 * k },
    { ...fit(pdf, c.full_name, "Display", 32 * k, 18 * k, w), color: INK, lead: 1.15, after: 2.5 * k },
    { ...fit(pdf, who, "Strong", 12 * k, 9.5 * k, w), color: GOLD, lead: 1.4, after: 5 * k },
    { ...wrap(pdf, `has successfully completed an internship at Vincisglobal in the role of ${c.role}, on the project “${c.project}”, from ${fmtDate(c.start_date)} to ${fmtDate(c.end_date)}.`, "Body", 12.5 * k, w), color: INK, lead: 1.5, after: 3.5 * k },
    c.work_done && { ...wrap(pdf, `Key work: ${c.work_done.replace(/\s+/g, " ")}`, "Body", 10.5 * k, w), color: SOFT, lead: 1.5, after: 0 },
  ].filter(Boolean);
}
const heightOf = (blocks) => blocks.reduce((h, b, i) => h + b.lines.length * b.size * MM * b.lead + (i < blocks.length - 1 ? b.after : 0), 0);

export async function buildCertificate(c, { signature, udyam }) {
  const text = [c.full_name, c.register_no, c.college, c.role, c.project, c.work_done].join(" ");
  if (!printable(text)) throw new Error("Certificates print in English letters only. Please retype the details that use another script.");
  const [fonts, bee, sig] = await Promise.all([loadEngine(), loadLogo(), toPng(signature)]);
  const pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  for (const f of fonts) { pdf.addFileToVFS(f.file, f.data); pdf.addFont(f.file, f.name, "normal"); }
  pdf.setProperties({ title: `Internship certificate ${c.code}`, author: "Vincisglobal", subject: c.full_name });
  drawDesign(pdf, bee, sig);

  // Main text: scaled down together until everything fits its zone.
  const zone = LAYOUT.body, room = zone.bottom - zone.top;
  let k = 1, blocks = bodyBlocks(pdf, c, k);
  while (heightOf(blocks) > room && k > 0.5) { k -= 0.04; blocks = bodyBlocks(pdf, c, k); }
  let y = zone.top + Math.max(0, (room - heightOf(blocks)) / 2);
  for (const b of blocks) {
    pdf.setFont(b.font, "normal"); pdf.setFontSize(b.size); pdf.setTextColor(...b.color);
    const step = b.size * MM * b.lead;
    for (const line of b.lines) {
      pdf.text(line.trim(), zone.x, y + step / 2, { align: "center", baseline: "middle" });
      y += step;
    }
    y += b.after;
  }

  // Issue date, ID and Udyam registration
  const m = LAYOUT.meta;
  let my = m.y;
  for (const [label, value] of [["Issue date", fmtDate(c.issue_date)], ["Certificate ID", c.code], udyam && ["Udyam Reg. No.", udyam]].filter(Boolean)) {
    pdf.setFontSize(9);
    pdf.setFont("Body", "normal"); pdf.setTextColor(...SOFT); pdf.text(label, m.x, my);
    pdf.setFont("Strong", "normal"); pdf.setTextColor(...INK); pdf.text(value, m.x + 28, my);
    my += 5.6;
  }

  // QR code as crisp vector squares on a white quiet zone
  const { x, y: qy, size } = LAYOUT.qr;
  const qr = window.qrcode(0, "M");
  qr.addData(VERIFY_BASE + c.code);
  qr.make();
  const n = qr.getModuleCount(), cell = size / (n + 8);
  pdf.setFillColor(255, 255, 255); pdf.rect(x, qy, size, size, "F");
  pdf.setFillColor(0, 0, 0);
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    if (!qr.isDark(r, q)) continue;
    let run = 1;
    while (q + run < n && qr.isDark(r, q + run)) run++;   // one bar per run: no hairline gaps in print
    pdf.rect(x + (q + 4) * cell, qy + (r + 4) * cell, run * cell, cell + 0.01, "F");
    q += run - 1;
  }
  pdf.setFont("Body", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(...SOFT);
  pdf.text("Scan to verify", x + size / 2, qy + size + 3.5, { align: "center" });
  pdf.link(x, qy, size, size, { url: VERIFY_BASE + c.code });
  return pdf;
}

export const pdfName = (c) => `${c.code} ${c.full_name}.pdf`.replace(/[\\/:*?"<>|]+/g, " ");
