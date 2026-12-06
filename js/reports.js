// Reports sub-module: each module lists its reports. Every report downloads as a PDF (jsPDF, bundled, works offline) or an Excel file (ExcelJS).
// "Data export" gives the raw entry tables of the module as Excel (or PDF) for any date range.
import { prodRows } from "./tf.js";
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast } from "./ui.js";
import { S as SC } from "./fields.js";
import { show } from "./forms.js";
import { xl, download } from "./imp.js";
import { monthly, yearNow } from "./prodcharts.js";
import { fifo, groupOf, takerOf, IN as FIN, OUT as FOUT } from "./fuel.js";
import { typeKpis, unitRows } from "./eur.js";
import { compute, vesselOf, iso } from "./laytime.js";
import { canView } from "./access.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtD = (s) => { if (!s) return ""; const [y, m, d] = String(s).slice(0, 10).split("-"); return d ? `${+d} ${MON[+m - 1]} ${y}` : `${MON[+m - 1]} ${y}`; };
const num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const r2 = (x) => Math.round(x * 100) / 100;

/* ---------- output ---------- */
let pdfLib;
const loadScript = (src) => new Promise((res, rej) => { const s = h("script", { src }); s.onload = res; s.onerror = () => rej(new Error("Could not load " + src)); document.head.append(s); });
export const jspdf = () => (pdfLib ||= (async () => { if (!window.jspdf) await loadScript("lib/jspdf.umd.min.js"); if (!window.jspdf?.jsPDF?.API?.autoTable) await loadScript("lib/jspdf.plugin.autotable.min.js"); return window.jspdf.jsPDF; })());
const fileName = (title, from, to) => `${title.replace(/[^A-Za-z0-9]+/g, "_")}_${from}${to && to !== from ? "_to_" + to : ""}`;
const cellText = (c, v) => (v === null || v === undefined || v === "" ? "" : c.num ? (typeof v === "number" ? v.toLocaleString("en-US", { minimumFractionDigits: c.dp ?? 0, maximumFractionDigits: c.dp ?? 0 }) : String(v)) : String(v));
const periodText = (from, to) => (from === to ? fmtD(from) : `${fmtD(from)} to ${fmtD(to)}`);

/** R = { title, cols: [{ l, num, dp }], rows: [[...]], foot?: [...], note? } */
export async function toPdf(R, from, to) {
  const J = await jspdf(), wide = R.cols.length > 8, doc = new J({ orientation: wide ? "landscape" : "portrait", unit: "mm", format: "a4" }), W = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text("CENTURY PEAK CORPORATION", W / 2, 14, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text("Dinagat Operations · Loreto, Dinagat Islands", W / 2, 19, { align: "center" });
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(R.title.toUpperCase(), W / 2, 27, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(`Period: ${periodText(from, to)}${R.sub ? " · " + R.sub : ""}`, W / 2, 32, { align: "center" });
  const ali = R.cols.map((c) => (c.num ? "right" : "left"));
  doc.autoTable({ startY: 37, head: [R.cols.map((c) => c.l)], body: R.rows.map((r) => r.map((v, i) => cellText(R.cols[i], v))), foot: R.foot ? [R.foot.map((v, i) => cellText(R.cols[i], v))] : undefined,
    theme: "grid", styles: { font: "helvetica", fontSize: R.cols.length > 14 ? 6 : R.cols.length > 9 ? 7 : 8, cellPadding: 1.2, lineColor: [205, 212, 222], lineWidth: 0.1, textColor: [38, 52, 69] },
    headStyles: { fillColor: [16, 36, 58], textColor: 255, fontStyle: "bold" }, footStyles: { fillColor: [231, 236, 242], textColor: [16, 36, 58], fontStyle: "bold" },
    columnStyles: Object.fromEntries(ali.map((a, i) => [i, { halign: a }])), margin: { left: 10, right: 10 }, showFoot: "lastPage",
    didParseCell: (d) => { if ((d.section === "head" || d.section === "foot") && ali[d.column.index] === "right") d.cell.styles.halign = "right"; } });
  let y = doc.lastAutoTable.finalY + 6; const H = doc.internal.pageSize.getHeight();
  if (R.note) { doc.setFontSize(7.5); doc.setTextColor(102, 118, 138); const L = doc.splitTextToSize(R.note, W - 20); if (y + L.length * 3.5 > H - 30) { doc.addPage(); y = 15; } doc.text(L, 10, y); y += L.length * 3.5 + 4; doc.setTextColor(38, 52, 69); }
  if (y > H - 28) { doc.addPage(); y = 20; }
  doc.setFontSize(8); const sig = ["Prepared by:", "Checked by:", "Approved by:"], cw = (W - 20) / 3;
  sig.forEach((s, i) => { doc.text(s, 10 + i * cw, y + 2); doc.line(10 + i * cw, y + 14, 10 + i * cw + cw - 12, y + 14); });
  const n = doc.getNumberOfPages(), who = Auth.session()?.user?.email || "";
  for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(7); doc.setTextColor(120); doc.text(`CPC-DIN · generated ${new Date().toLocaleString("en-GB")} by ${who}`, 10, H - 7); doc.text(`Page ${p} of ${n}`, W - 10, H - 7, { align: "right" }); }
  doc.save(fileName(R.title, from, to) + ".pdf");
}
export async function toXlsx(R, from, to) {
  const X = await xl(), wb = new X.Workbook(), ws = wb.addWorksheet(R.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  ws.addRow(["CENTURY PEAK CORPORATION – Dinagat Operations"]).font = { bold: true, size: 12 };
  ws.addRow([R.title]).font = { bold: true, size: 11 };
  ws.addRow([`Period: ${periodText(from, to)}${R.sub ? " · " + R.sub : ""}`]); ws.addRow([]);
  const hr = ws.addRow(R.cols.map((c) => c.l)); hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF10243A" } }; c.alignment = { vertical: "middle", wrapText: true }; });
  for (const r of R.rows) ws.addRow(r.map((v) => (v === "" || v === undefined ? null : v)));
  if (R.foot) { const f = ws.addRow(R.foot.map((v) => (v === "" ? null : v))); f.font = { bold: true }; f.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE7ECF2" } })); }
  if (R.note) { ws.addRow([]); ws.addRow([R.note]).font = { italic: true, color: { argb: "FF66768A" } }; }
  R.cols.forEach((c, i) => { const col = ws.getColumn(i + 1); if (c.num) col.numFmt = c.dp ? "#,##0." + "0".repeat(c.dp) : "#,##0";
    col.width = Math.min(40, Math.max(8, String(c.l).length + 2, ...R.rows.slice(0, 300).map((r) => String(cellText(c, r[i])).length + 2))); });
  ws.views = [{ state: "frozen", ySplit: 5 }];
  download(fileName(R.title, from, to) + ".xlsx", await wb.xlsx.writeBuffer());
}

/* ---------- generic table export (the data-entry tables) ---------- */
const dateField = (t) => SC(t).fields.find((f) => f.t === "date" || f.t === "ts" || f.n === "period");
export function tableReport(t, from, to) {
  const S = SC(t), df = dateField(t), cols = S.cols.map((c) => S.fields.find((f) => f.n === c)).filter(Boolean).filter((f) => !/_inc|rate_php/.test(f.n));
  const rows = DB.live(t).filter((r) => { if (!df) return true; const v = String(r[df.n] || ""); if (!v) return false; return df.n === "period" ? v >= from.slice(0, 7) && v <= to.slice(0, 7) : v.slice(0, 10) >= from && v.slice(0, 10) <= to; })
    .sort((a, b) => (df ? String(a[df.n]).localeCompare(String(b[df.n])) : 0));
  return { title: S.title, cols: cols.map((f) => ({ l: f.l, num: f.t === "num" || f.t === "int", dp: f.t === "num" ? 2 : 0 })), rows: rows.map((r) => cols.map((f) => (f.t === "num" || f.t === "int" ? (r[f.n] === null || r[f.n] === undefined || r[f.n] === "" ? "" : +r[f.n]) : show(t, f, r)))), note: `${rows.length} row(s). Deleted rows are not included.` };
}

/* ---------- report definitions ---------- */
const ops = () => new Map(DB.live("contractor").map((c) => [c.id, c.name]));
const inMonths = (p, from, to) => p >= from.slice(0, 7) && p <= to.slice(0, 7);
const REPORTS = {
  production: [
    { title: "Monthly Production Summary", desc: "Ore, limonite, saprolite and waste per month, stripping ratio and daily averages. All contractors or one.", contractor: true,
      run: (from, to, o) => { const Y = [...new Set([from.slice(0, 4), to.slice(0, 4)])], rows = [], T = { lim: 0, sap: 0, ore: 0, waste: 0, trips: 0, days: 0 };
        for (const y of Y) for (const m of monthly(y).M) { if (!inMonths(m.p, from, to)) continue; const x = o.contractor ? m.by[o.contractor] : m.all; if (!x) continue;
          rows.push([`${m.label} ${m.p.slice(0, 4)}`, m.days, x.lim, x.sap, x.ore, x.waste, x.ore + x.waste, x.ore ? r2(x.waste / x.ore) : "", r2(x.ore / m.days), x.trips]); for (const k of ["lim", "sap", "ore", "waste", "trips"]) T[k] += x[k]; T.days += m.days; }
        return { sub: o.contractor || "All contractors", cols: [{ l: "Month" }, { l: "Days", num: 1 }, { l: "Limonite (WMT)", num: 1 }, { l: "Saprolite (WMT)", num: 1 }, { l: "Total Ore (WMT)", num: 1 }, { l: "Waste (WMT)", num: 1 }, { l: "Material Moved (WMT)", num: 1 }, { l: "Stripping Ratio", num: 1, dp: 2 }, { l: "Ore per Day (WMT)", num: 1 }, { l: "Trips", num: 1 }],
          rows, foot: ["Total", T.days, T.lim, T.sap, T.ore, T.waste, T.ore + T.waste, T.ore ? r2(T.waste / T.ore) : "", T.days ? r2(T.ore / T.days) : "", T.trips], note: "Waste includes topsoil. Days are calendar days (to today for the current month)." }; } },
    { title: "Production by Contractor", desc: "Totals per contractor for the period.",
      run: (from, to) => { const by = {}, O = ops();
        for (const r of prodRows()) { const p = String(r.period || "").slice(0, 7); if (!inMonths(p, from, to)) continue; const k = O.get(r.operator_id) || "Not set", x = (by[k] ||= { lim: 0, sap: 0, ore: 0, waste: 0, trips: 0 });
          const ore = num(r.ore_wmt) || num(r.limonite_wmt) + num(r.saprolite_wmt) + num(r.transition_wmt) + num(r.lowgrade_wmt); x.ore += ore; x.lim += num(r.limonite_wmt); x.sap += num(r.saprolite_wmt); x.waste += num(r.waste_wmt) + num(r.topsoil_wmt); x.trips += num(r.ore_trips) + num(r.waste_trips); }
        const L = Object.entries(by).sort(), T = L.reduce((a, [, x]) => ({ lim: a.lim + x.lim, sap: a.sap + x.sap, ore: a.ore + x.ore, waste: a.waste + x.waste, trips: a.trips + x.trips }), { lim: 0, sap: 0, ore: 0, waste: 0, trips: 0 });
        return { cols: [{ l: "Contractor" }, { l: "Limonite (WMT)", num: 1 }, { l: "Saprolite (WMT)", num: 1 }, { l: "Total Ore (WMT)", num: 1 }, { l: "Waste (WMT)", num: 1 }, { l: "Material Moved (WMT)", num: 1 }, { l: "Stripping Ratio", num: 1, dp: 2 }, { l: "Share of Ore", num: 1 }, { l: "Trips", num: 1 }],
          rows: L.map(([k, x]) => [k, x.lim, x.sap, x.ore, x.waste, x.ore + x.waste, x.ore ? r2(x.waste / x.ore) : "", T.ore ? Math.round((x.ore / T.ore) * 100) + "%" : "", x.trips]),
          foot: ["Total", T.lim, T.sap, T.ore, T.waste, T.ore + T.waste, T.ore ? r2(T.waste / T.ore) : "", "100%", T.trips] }; } },
    { title: "Daily Haulage Summary", desc: "Trip tickets per day and material: trips and WMT (void tickets excluded).",
      run: (from, to) => { const by = {}, mat = (id) => DB.get("material", id)?.name || "Not set";
        for (const r of DB.live("trip_ticket")) { if (r.ticket_state === "void" || !(r.prod_date >= from && r.prod_date <= to)) continue; const k = r.prod_date + "|" + mat(r.material_id), x = (by[k] ||= { n: 0, w: 0 }); x.n++; x.w += num(r.wmt); }
        const L = Object.entries(by).sort(), T = L.reduce((a, [, x]) => ({ n: a.n + x.n, w: a.w + x.w }), { n: 0, w: 0 });
        return { cols: [{ l: "Date" }, { l: "Material" }, { l: "Trips", num: 1 }, { l: "WMT", num: 1, dp: 2 }], rows: L.map(([k, x]) => [fmtD(k.split("|")[0]), k.split("|")[1], x.n, r2(x.w)]), foot: ["Total", "", T.n, r2(T.w)] }; } },
  ],
  shipping: [
    { title: "Shipment Summary", desc: "Completed shipments that sailed (or were completed) in the period: B/L quantity, laytime, demurrage and despatch.",
      run: (from, to) => { const L = DB.live("nomination").filter((n) => n.state === "completed").filter((n) => { const d = String(n.sailed_at || n.completed_at || "").slice(0, 10); return d >= from && d <= to; })
          .sort((a, b) => String(a.sailed_at || a.completed_at).localeCompare(String(b.sailed_at || b.completed_at)));
        const rows = L.map((n) => { const c = compute(n.id); return [n.shipment_no || "", vesselOf(n), n.buyer || "", fmtD(isNaN(c.start) ? "" : iso(c.start)), fmtD(String(n.sailed_at || n.completed_at || "")), num(n.bl_qty_wmt), isFinite(c.allowed) ? r2(c.allowed) : "", r2(c.used), r2(c.demurrage), r2(c.despatch)]; });
        const T = rows.reduce((a, r) => ({ q: a.q + r[5], dem: a.dem + r[8], des: a.des + r[9] }), { q: 0, dem: 0, des: 0 });
        return { cols: [{ l: "Shipment No." }, { l: "Vessel" }, { l: "Buyer" }, { l: "Laytime Commenced" }, { l: "Sailed" }, { l: "B/L (WMT)", num: 1 }, { l: "Allowed (days)", num: 1, dp: 2 }, { l: "Used (days)", num: 1, dp: 2 }, { l: "Demurrage (USD)", num: 1, dp: 2 }, { l: "Despatch (USD)", num: 1, dp: 2 }],
          rows, foot: [`${rows.length} shipment(s)`, "", "", "", "", T.q, "", "", r2(T.dem), r2(T.des)], note: "The Daily Laytime Report of each shipment prints from Shipping → Daily Laytime." }; } },
  ],
  supply: [
    { title: "Fuel Issuance by Equipment Type", desc: "Diesel issued per equipment type with FIFO cost.",
      run: (from, to) => { const all = DB.live("fuel_txn"), F = fifo(all), by = {};
        for (const r of all) if (r.txn_type === "Issuance" && r.txn_date >= from && r.txn_date <= to) { const x = (by[groupOf(r)] ||= { l: 0, c: 0, n: 0 }); x.l += num(r.liters); x.c += F.cost[r.id]?.cost || 0; x.n++; }
        const L = Object.entries(by).sort((a, b) => b[1].l - a[1].l), T = L.reduce((a, [, x]) => ({ l: a.l + x.l, c: a.c + x.c, n: a.n + x.n }), { l: 0, c: 0, n: 0 });
        return { cols: [{ l: "Equipment Type" }, { l: "Issuances", num: 1 }, { l: "Litres", num: 1 }, { l: "Share", num: 1 }, { l: "FIFO Cost (PHP)", num: 1, dp: 2 }, { l: "Avg PHP/L", num: 1, dp: 2 }],
          rows: L.map(([k, x]) => [k, x.n, Math.round(x.l), T.l ? Math.round((x.l / T.l) * 100) + "%" : "", r2(x.c), x.l ? r2(x.c / x.l) : ""]), foot: ["Total", T.n, Math.round(T.l), "100%", r2(T.c), T.l ? r2(T.c / T.l) : ""],
          note: "Depot issuances carry the measurement correction factor. Cost is FIFO from deliveries; receipts without a price take the last price." }; } },
    { title: "Fuel Issuance by Unit", desc: "Diesel issued per unit, craft or user with FIFO cost.",
      run: (from, to) => { const all = DB.live("fuel_txn"), F = fifo(all), by = {};
        for (const r of all) if (r.txn_type === "Issuance" && r.txn_date >= from && r.txn_date <= to) { const k = takerOf(r) || "Not recorded", x = (by[k] ||= { g: groupOf(r), l: 0, c: 0, n: 0 }); x.l += num(r.liters); x.c += F.cost[r.id]?.cost || 0; x.n++; }
        const L = Object.entries(by).sort((a, b) => a[1].g.localeCompare(b[1].g) || b[1].l - a[1].l), T = L.reduce((a, [, x]) => ({ l: a.l + x.l, c: a.c + x.c, n: a.n + x.n }), { l: 0, c: 0, n: 0 });
        return { cols: [{ l: "Unit / User" }, { l: "Type" }, { l: "Issuances", num: 1 }, { l: "Litres", num: 1 }, { l: "FIFO Cost (PHP)", num: 1, dp: 2 }], rows: L.map(([k, x]) => [k, x.g, x.n, Math.round(x.l), r2(x.c)]), foot: ["Total", "", T.n, Math.round(T.l), r2(T.c)] }; } },
    { title: "Fuel Deliveries", desc: "Deliveries received in the period with price and amount.",
      run: (from, to) => { const L = DB.live("fuel_txn").filter((r) => r.txn_type === "Delivery" && r.txn_date >= from && r.txn_date <= to).sort((a, b) => a.txn_date.localeCompare(b.txn_date));
        const rows = L.map((r) => [fmtD(r.txn_date), DB.get("fuel_supplier", r.supplier_id)?.name || DB.get("craft", r.craft_id)?.name || "", r.po_no || "", num(r.liters), r.price_php === null || r.price_php === "" || r.price_php === undefined ? "" : +r.price_php, r.price_php ? r2(num(r.liters) * +r.price_php) : ""]);
        const T = rows.reduce((a, r) => ({ l: a.l + r[3], amt: a.amt + (+r[5] || 0) }), { l: 0, amt: 0 });
        return { cols: [{ l: "Date" }, { l: "Supplier / Source" }, { l: "PO No." }, { l: "Litres", num: 1 }, { l: "Price (PHP/L)", num: 1, dp: 2 }, { l: "Amount (PHP)", num: 1, dp: 2 }], rows, foot: [`${rows.length} delivery(ies)`, "", "", T.l, "", r2(T.amt)] }; } },
    { title: "Monthly Fuel Balance", desc: "Receipts, issues and book balance per month (one site pool).",
      run: (from, to) => { const IN = [...FIN], OUT = [...FOUT], all = DB.live("fuel_txn"), F = fifo(all), M = {};
        let bal = 0; const sorted = [...all].sort((a, b) => a.txn_date.localeCompare(b.txn_date));
        for (const r of sorted) { const k = r.txn_date.slice(0, 7), q = num(r.liters), x = (M[k] ||= { open: bal, inq: 0, out: 0, c: 0 }); if (IN.includes(r.txn_type)) { x.inq += q; bal += q; } else if (OUT.includes(r.txn_type)) { x.out += q; bal -= q; x.c += F.cost[r.id]?.cost || 0; } x.close = bal; }
        const L = Object.entries(M).filter(([k]) => inMonths(k, from, to)).sort();
        return { cols: [{ l: "Month" }, { l: "Opening (L)", num: 1 }, { l: "Received (L)", num: 1 }, { l: "Issued / Out (L)", num: 1 }, { l: "Closing (L)", num: 1 }, { l: "FIFO Cost of Out (PHP)", num: 1, dp: 2 }],
          rows: L.map(([k, x]) => [`${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}`, Math.round(x.open), Math.round(x.inq), Math.round(x.out), Math.round(x.close), r2(x.c)]),
          foot: ["Period", L.length ? Math.round(L[0][1].open) : 0, Math.round(L.reduce((s, [, x]) => s + x.inq, 0)), Math.round(L.reduce((s, [, x]) => s + x.out, 0)), L.length ? Math.round(L.at(-1)[1].close) : 0, r2(L.reduce((s, [, x]) => s + x.c, 0))],
          note: "Transfers between depots and in-house craft tanks stay inside the site pool and are not counted." }; } },
  ],
  equipment: [
    { title: "Equipment Utilization by Type", desc: "Planned, operating, standby and breakdown hours with MA, UA and EU per equipment type.",
      run: (from, to) => { const L = typeKpis(from, to), p = (x) => (isFinite(x) ? Math.round(x) + "%" : ""), nm = (t) => t.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        return { cols: [{ l: "Equipment Type" }, { l: "Units", num: 1 }, { l: "Planned (h)", num: 1 }, { l: "Operating (h)", num: 1 }, { l: "Standby (h)", num: 1 }, { l: "Breakdown (h)", num: 1 }, { l: "MA", num: 1 }, { l: "UA", num: 1 }, { l: "EU", num: 1 }, { l: "Long Down", num: 1 }],
          rows: L.map((o) => [nm(o.ty), o.units, Math.round(o.plan), Math.round(o.opc), Math.round(o.stby), Math.round(o.bd), p(o.MA), p(o.UA), p(o.EU), o.ld]),
          note: "Planned hours per calendar day per unit by type (excavator 20, water truck 22, grader / compactor / loader 12, service vehicle 10). A day with no EUR is breakdown; long-down units are breakdown for the whole period; units under 50% of plan have standby counted as breakdown. Dump trucks are excluded." }; } },
    { title: "Equipment Utilization by Unit", desc: "The same figures for every unit.",
      run: (from, to) => { const L = unitRows(from, to), p = (x) => (isFinite(x) ? Math.round(x) + "%" : ""), nm = (t) => t.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        return { cols: [{ l: "Unit" }, { l: "Type" }, { l: "Days with EUR", num: 1 }, { l: "Planned (h)", num: 1 }, { l: "Operating (h)", num: 1 }, { l: "Standby (h)", num: 1 }, { l: "Breakdown (h)", num: 1 }, { l: "MA", num: 1 }, { l: "UA", num: 1 }, { l: "EU", num: 1 }, { l: "Status" }],
          rows: L.map((o) => [o.unit, nm(o.ty), o.n, Math.round(o.plan || 0), Math.round(o.opc || 0), Math.round(o.stby || 0), Math.round(o.bd || 0), p(o.MA), p(o.UA), p(o.EU), o.ld ? "Long down" : o.low ? "Low use" : ""]) }; } },
  ],
  manpower: [],
};
const EXPORTS = { production: ["trip_ticket", "mpd_production", "ticket_booklet"], shipping: ["nomination", "sof_event", "draft_survey_report", "craft_rob", "craft_engine_log"], supply: ["fuel_txn", "fuel_dip"], equipment: ["eur", "work_order", "unit_status"], manpower: ["shift_day"] };

/** the Reports page of a module */
export function reportsPage(root, module) {
  if (!canView(module)) return root.append(card("Reports", h("p", { class: "muted" }, "You have no access to this module.")));
  const Y = yearNow(), now = today(), thisM = now.slice(0, 7);
  const from = h("input", { type: "date", value: localStorage.getItem("cpcdin_rep_from") || `${Y}-01-01` }), to = h("input", { type: "date", value: localStorage.getItem("cpcdin_rep_to") || (String(Y) === now.slice(0, 4) ? now : `${Y}-12-31`) });
  const keep = () => { localStorage.setItem("cpcdin_rep_from", from.value); localStorage.setItem("cpcdin_rep_to", to.value); }; from.onchange = to.onchange = keep;
  const set = (a, b) => { from.value = a; to.value = b; keep(); };
  const last = (k) => { const [y, m] = k.split("-").map(Number); return `${k}-${pad(new Date(y, m, 0).getDate())}`; };
  const prevM = (() => { const d = new Date(); d.setDate(0); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; })();
  const conSel = h("select", {}, h("option", { value: "" }, "All Contractors"), ...[...new Set(DB.live("contractor").map((c) => c.name))].sort().map((n) => h("option", { value: n }, n)));
  const go = (def, kind) => async (e) => {
    if (!from.value || !to.value || from.value > to.value) return toast("Set a valid period: From must be on or before To", true);
    const b = e?.currentTarget; if (b) b.disabled = true;
    try { const R = { title: def.title, ...def.run(from.value, to.value, { contractor: conSel.value }) }; if (!R.rows.length) toast("Nothing in this period; the file has headings only");
      await (kind === "pdf" ? toPdf(R, from.value, to.value) : toXlsx(R, from.value, to.value)); }
    catch (err) { toast(err.message, true); } finally { if (b) b.disabled = false; }
  };
  const row = (def) => h("div", { class: "rep-row" }, h("div", {}, h("div", { class: "rtitle" }, def.title), h("div", { class: "muted small" }, def.desc), def.contractor ? h("label", { class: "small muted" }, "Contractor ", conSel) : ""),
    h("div", { class: "rep-btns" }, h("button", { class: "btn", "data-pdf": def.title, onclick: go(def, "pdf") }, "PDF"), h("button", { class: "btn", "data-xlsx": def.title, onclick: go(def, "xlsx") }, "Excel")));
  const exp = (EXPORTS[module] || []).filter((t) => DB.live(t) !== undefined).map((t) => ({ title: SC(t).title, desc: "As entered: every column of the list, display values.", run: (a, b) => tableReport(t, a, b) }));
  const defs = REPORTS[module] || [];
  root.append(card("Reports",
    h("div", { class: "bar" }, h("label", { class: "row" }, "From ", from), h("label", { class: "row" }, "To ", to),
      btn("This month", () => set(`${thisM}-01`, now)), btn("Last month", () => set(`${prevM}-01`, last(prevM))), btn(`Year ${Y}`, () => set(`${Y}-01-01`, `${Y}-12-31`))),
    defs.length ? h("div", { class: "rep-list" }, defs.map(row)) : h("p", { class: "muted" }, "Summary reports for this module will be added as its entry screens are built. The entry tables export below.")),
    exp.length ? card("Data Export", h("p", { class: "muted small" }, "The entry tables of this module for the same period."), h("div", { class: "rep-list" }, exp.map(row))) : "");
}
