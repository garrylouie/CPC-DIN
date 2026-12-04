// Excel templates and import for every table, driven by the schema. Rows are checked with the same rules as the entry forms.
import { SCHEMA } from "./schema.js";
import { S as SC } from "./fields.js";
import * as DB from "./db.js";
import { h, sheet, toast, btn } from "./ui.js";
import { cap, isNum, validDate } from "./util.js";
import { derive, check, labelOf } from "./rules.js";
import { refRows } from "./forms.js";

let lib;
export const xl = () => (lib ||= new Promise((res, rej) => {
  if (window.ExcelJS) return res(window.ExcelJS);
  const s = h("script", { src: "lib/exceljs.min.js" }); s.onload = () => res(window.ExcelJS); s.onerror = () => rej(new Error("Could not load the Excel library")); document.head.append(s);
}));
const norm = (s) => String(s ?? "").toLowerCase().replace(/\*/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const colName = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
export const download = (name, buf) => { const a = h("a", { href: URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })), download: name }); document.body.append(a); a.click(); a.remove(); };
const PRE = { mpd_production: ["period"] };          // prefilled by the template: a row with only these filled is an untouched row
const typeText = { text: "Text", num: "Number", int: "Whole number", date: "Date (YYYY-MM-DD)", ts: "Date and time", bool: "Yes / No", sel: "Choose one", ref: "Must match the register" };

/** opts: { rows: [{field: value}], note } */
export async function template(t, opts = {}) {
  const X = await xl(), S = SC(t), fs = S.fields.filter((f) => !(opts.skip || []).includes(f.n));
  const wb = new X.Workbook(), ws = wb.addWorksheet("Data"), how = wb.addWorksheet("How to fill this in"), ls = wb.addWorksheet("Lists", { state: "hidden" });
  ws.addRow(fs.map((f) => f.l)); ws.views = [{ state: "frozen", ySplit: 1 }];
  fs.forEach((f, i) => { const c = ws.getCell(1, i + 1); c.font = { bold: true }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: f.req ? "FFFFE8A3" : "FFE6EAF2" } }; ws.getColumn(i + 1).width = Math.max(14, f.l.length + 4); });
  (opts.rows || []).forEach((o) => ws.addRow(fs.map((f) => o[f.n] ?? null)));
  let lc = 0;
  fs.forEach((f, i) => {
    let dv = null;
    if (f.t === "sel") dv = { type: "list", allowBlank: true, formulae: [`"${f.opts.join(",")}"`] };
    if (f.t === "ref") {
      const names = refRows(f).map((r) => labelOf(f.ref, r)); lc++;
      names.forEach((n, k) => (ls.getCell(k + 1, lc).value = n));
      if (names.length) dv = { type: "list", allowBlank: true, formulae: [`Lists!$${colName(lc - 1)}$1:$${colName(lc - 1)}$${names.length}`] };
    }
    if (f.t === "num" || f.t === "int") dv = { type: f.t === "int" ? "whole" : "decimal", operator: "between", allowBlank: true, formulae: [f.min ?? 0, f.max ?? 1e12], showErrorMessage: true, errorTitle: f.l, error: "Number out of range" };
    if (dv) for (let r = 2; r <= 600; r++) ws.getCell(r, i + 1).dataValidation = dv;
  });
  how.addRow(["Column", "Required", "Type", "Allowed values / notes"]); how.getRow(1).font = { bold: true };
  fs.forEach((f) => how.addRow([f.l, f.req ? "Yes" : "", typeText[f.t], f.t === "sel" ? f.opts.join(", ") : f.t === "ref" ? `Type the exact name as in ${SCHEMA[f.ref].title}` : [f.min != null ? `min ${f.min}` : "", f.max != null ? `max ${f.max}` : ""].filter(Boolean).join(", ")]));
  how.addRow([]); (opts.note ? [opts.note] : []).forEach((n) => how.addRow([n]));
  how.addRow(["Rows with a problem are skipped and listed; nothing is imported until you confirm. An existing row with the same key is updated, not duplicated."]);
  how.columns = [{ width: 28 }, { width: 10 }, { width: 24 }, { width: 70 }];
  download(`${S.title.replace(/\W+/g, "_")}_template.xlsx`, await wb.xlsx.writeBuffer());
}

const cellVal = (c) => { let v = c?.value; if (v && typeof v === "object" && !(v instanceof Date)) v = "result" in v ? v.result : v.richText ? v.richText.map((x) => x.text).join("") : v.text ?? null; return v; };
function conv(f, raw) {
  if (raw == null || raw === "") return { v: null };
  const s = raw instanceof Date ? "" : String(raw).trim();
  if (f.t === "text") return { v: s || (raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw)) };
  if (f.t === "num" || f.t === "int") { const n = typeof raw === "number" ? raw : +s.replace(/,/g, ""); return isNum(n) ? { v: n } : { err: `"${s}" is not a number` }; }
  if (f.t === "date") { const d = raw instanceof Date ? raw.toISOString().slice(0, 10) : s; return validDate(d) ? { v: d } : { err: `"${s}" is not a date (use YYYY-MM-DD)` }; }
  if (f.t === "ts") { const d = raw instanceof Date ? raw.toISOString().slice(0, 16) : s.replace(" ", "T"); return Number.isNaN(Date.parse(d)) ? { err: `"${s}" is not a date and time` } : { v: d.slice(0, 16) }; }
  if (f.t === "bool") { const b = ["yes", "y", "true", "1"].includes(s.toLowerCase()) ? true : ["no", "n", "false", "0"].includes(s.toLowerCase()) ? false : null; return b == null ? { err: `"${s}" is not Yes or No` } : { v: b }; }
  if (f.t === "sel") { const o = f.opts.find((x) => x === s.toLowerCase().replace(/\s+/g, "_") || norm(x) === norm(s)); return o ? { v: o } : { err: `"${s}" is not one of: ${f.opts.join(", ")}` }; }
  if (f.t === "ref") { const alt = (x) => (f.ref === "shift_slot" ? `${labelOf(f.ref, x)} (${DB.get("shift_type", x.shift_type_id)?.name || ""})` : null);   // "Day shift (2 x 12-hr)"
    const r = refRows({ ...f, where: null }).find((x) => norm(labelOf(f.ref, x)) === norm(s)) || refRows({ ...f, where: null }).find((x) => alt(x) && norm(alt(x)) === norm(s)); return r ? { v: r.id } : { err: `"${s}" is not in ${SCHEMA[f.ref].title}` }; }
  return { v: s };
}
export async function parse(t, file) {
  const X = await xl(), S = SC(t), wb = new X.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet("Data") || wb.worksheets[0], hdr = ws.getRow(1), map = {}, unknown = [];
  hdr.eachCell((c, i) => { const k = norm(cellVal(c)); const f = S.fields.find((x) => norm(x.l) === k || norm(x.n) === k); if (f) map[i] = f; else if (k) unknown.push(String(cellVal(c))); });
  const key = (v) => S.uniq.map((k) => String(v[k] ?? "").trim().toLowerCase()).join("|");
  const seen = new Map(), rows = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const raw = {}; let any = false;
    for (const [i, f] of Object.entries(map)) { const v = cellVal(row.getCell(+i)); if (v != null && v !== "" && !(PRE[t] || []).includes(f.n)) any = true; raw[f.n] = v; }
    if (!any) return;
    const first = String(cellVal(row.getCell(+Object.keys(map)[0])) ?? ""); if (/^total/i.test(first)) return;
    const vals = {}, errs = {};
    for (const f of Object.values(map)) { const r = conv(f, raw[f.n]); if (r.err) errs[f.n] = r.err; else vals[f.n] = r.v; }
    rows.push({ n, vals, errs });
  });
  for (const r of rows) {
    if (Object.keys(r.errs).length) continue;
    const v = derive(t, { ...Object.fromEntries(S.fields.filter((f) => f.d !== undefined).map((f) => [f.n, f.d])), ...r.vals });
    const k = key(v), ex = S.uniq.length && k.replace(/\|/g, "") ? DB.live(t).find((x) => key(x) === k) : null;
    r.vals = v; r.existing = ex || null;
    Object.assign(r.errs, check(t, v, ex));
    if (k.replace(/\|/g, "") && seen.has(k) && !r.errs[S.uniq[0]]) r.errs[S.uniq[0]] = `Repeated in this file (row ${seen.get(k)})`;
    seen.set(k, r.n);
  }
  return { rows, unknown, missing: S.fields.filter((f) => f.req && !Object.values(map).includes(f) && f.t !== "bool").map((f) => f.l) };
}
export async function commit(t, rows) {
  const S = SC(t);
  await DB.saveMany(t, rows.map((r) => [Object.fromEntries(S.fields.map((f) => [f.n, r.vals[f.n] ?? null])), r.existing]));
}
/** the "Import from Excel" sheet. opts: { rows, note, skip, after } */
export function importSheet(t, opts = {}) {
  const S = SC(t), out = h("div", {});
  const file = h("input", { type: "file", accept: ".xlsx", onchange: async () => {
    if (!file.files[0]) return;
    out.replaceChildren(h("p", { class: "muted" }, "Checking…"));
    try {
      const r = await parse(t, file.files[0]), ok = r.rows.filter((x) => !Object.keys(x.errs).length), bad = r.rows.filter((x) => Object.keys(x.errs).length);
      out.replaceChildren(...[
        h("p", {}, h("b", {}, `${ok.length} row(s) ready`), ok.filter((x) => x.existing).length ? ` (${ok.filter((x) => x.existing).length} update existing)` : "", bad.length ? h("span", { class: "badtxt" }, ` · ${bad.length} with problems`) : ""),
        r.missing.length ? h("p", { class: "badtxt" }, "Missing columns: " + r.missing.join(", ")) : null,
        r.unknown.length ? h("p", { class: "muted" }, "Ignored columns: " + r.unknown.join(", ")) : null,
        bad.length ? h("div", { class: "errs" }, bad.slice(0, 40).map((x) => h("div", {}, h("b", {}, `Row ${x.n}: `), Object.entries(x.errs).map(([k, m]) => `${S.fields.find((f) => f.n === k)?.l || k}: ${m}`).join(" · "))), bad.length > 40 ? h("div", { class: "muted" }, `…and ${bad.length - 40} more`) : null) : null,
        ok.length && !r.missing.length ? btn(`Import ${ok.length} row(s)`, async () => { await commit(t, ok); toast(`${ok.length} imported`); opts.after?.(); document.querySelector(".back")?.remove(); }, "primary") : null].filter(Boolean));
    } catch (e) { out.replaceChildren(h("p", { class: "badtxt" }, "Could not read the file: " + e.message)); }
  } });
  return sheet(`Import ${S.title.toLowerCase()}`, h("div", {}, btn("Download template", () => template(t, opts).catch((e) => toast(e.message, true))),
    h("p", { class: "muted" }, "Fill the template, then choose it below. Nothing is saved until you confirm."), file, out), [{ label: "Close", onclick: (c) => c() }]);
}
