// Tickets → Summary: trip tickets grouped by any of the ticket form's fields, with trips, WMT, BCM and late receipts. Printable and exportable to Excel.
import * as DB from "./db.js";
import { h, card, btn, toast } from "./ui.js";
import { S as SC } from "./fields.js";
import { show } from "./forms.js";
import { xl, download } from "./imp.js";
import { printView, letterhead, signs } from "./laytimeui.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) ?? d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
const pad = (x) => String(x).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmt = (x, d = 0) => (+x || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/** the ticket form's fields you can group by, in form order */
export const DIMS = ["prod_date", "shift", "booklet_id", "haul_route_id", "truck_id", "driver_id", "loader_id", "material", "block_id", "ore_class", "dest_pile_id", "dest_dump_id", "ticket_state", "late_receipt", "late_ok"];
const PRESETS = [["All fields", DIMS.filter((d) => !["booklet_id", "ticket_state", "late_receipt", "late_ok"].includes(d))], ["Daily by route", ["prod_date", "shift", "haul_route_id", "material", "ore_class"]],
  ["By truck and driver", ["truck_id", "driver_id"]], ["By loader", ["loader_id", "material"]], ["By source and destination", ["block_id", "material", "ore_class", "dest_pile_id", "dest_dump_id"]], ["Monthly by material", ["month", "material", "ore_class"]]];

/** group the tickets; returns { rows: [{ keys, trips, wmt, bcm, late, nos }], tot } */
export function summarize(tickets, dims) {
  const S = SC("trip_ticket"), F = Object.fromEntries(S.fields.map((f) => [f.n, f]));
  const keyOf = (r, d) => (d === "month" ? String(r.prod_date || "").slice(0, 7) : F[d] ? show("trip_ticket", F[d], r) : "");
  const by = new Map();
  for (const r of tickets) {
    const keys = dims.map((d) => keyOf(r, d)), k = keys.join("\u0001");
    if (!by.has(k)) by.set(k, { keys, trips: 0, wmt: 0, bcm: 0, late: 0, nos: [] });
    const g = by.get(k); g.trips++; g.wmt += +r.wmt || 0; g.bcm += +r.bcm || 0; if (r.late_receipt) g.late++; if (r.ticket_no != null) g.nos.push(+r.ticket_no);
  }
  const rows = [...by.values()].sort((a, b) => { for (let i = 0; i < dims.length; i++) { const c = String(a.keys[i]).localeCompare(String(b.keys[i]), undefined, { numeric: true }); if (c) return c; } return 0; });
  const tot = rows.reduce((t, g) => ({ trips: t.trips + g.trips, wmt: t.wmt + g.wmt, bcm: t.bcm + g.bcm, late: t.late + g.late }), { trips: 0, wmt: 0, bcm: 0, late: 0 });
  return { rows, tot };
}
const label = (d) => (d === "month" ? "Month" : SC("trip_ticket").fields.find((f) => f.n === d)?.l || d);
const range = (ns) => (ns.length ? `${Math.min(...ns)}–${Math.max(...ns)}` : "");

export function ticketSummary(root) {
  const now = new Date(), first = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
  const from = h("input", { type: "date", value: pref("ts_from", first) }), to = h("input", { type: "date", value: pref("ts_to", ymd(now)) });
  const voids = h("select", {}, [["live", "Exclude void tickets"], ["all", "Include void tickets"], ["void", "Void tickets only"]].map(([v, l]) => h("option", { value: v, selected: v === pref("ts_void", "live") }, l)));
  let dims = JSON.parse(pref("ts_dims", JSON.stringify(PRESETS[0][1])));
  const picks = h("div", { class: "chips" }), presets = h("div", { class: "chips" }), sum = h("div", { class: "sumline" }), box = h("div", { class: "tbl" });
  const tickets = () => DB.live("trip_ticket").filter((r) => (!from.value || String(r.prod_date) >= from.value) && (!to.value || String(r.prod_date) <= to.value) &&
    (voids.value === "all" || (voids.value === "void" ? r.ticket_state === "void" : r.ticket_state !== "void")));
  const save = () => { setPref("ts_from", from.value); setPref("ts_to", to.value); setPref("ts_void", voids.value); setPref("ts_dims", JSON.stringify(dims)); };
  const drawPicks = () => {
    presets.replaceChildren(h("span", { class: "muted" }, "Quick views:"), ...PRESETS.map(([l, ds]) => h("button", { class: "chip" + (JSON.stringify(ds) === JSON.stringify(dims) ? " on" : ""), onclick: () => { dims = [...ds]; draw(); } }, l)));
    picks.replaceChildren(h("span", { class: "muted" }, "Group by:"), ...["month", ...DIMS].map((d) => h("label", { class: "chip" + (dims.includes(d) ? " on" : "") },
      h("input", { type: "checkbox", checked: dims.includes(d), onchange: (e) => { dims = e.target.checked ? [...dims, d] : dims.filter((x) => x !== d); const order = ["month", ...DIMS]; dims.sort((a, b) => order.indexOf(a) - order.indexOf(b)); draw(); } }), label(d))));
  };
  const table = (R) => h("table", { class: "rep-t small" },
    h("thead", {}, h("tr", {}, ...dims.map((d) => h("th", {}, label(d))), h("th", { class: "r" }, "Trips"), h("th", { class: "r" }, "WMT"), h("th", { class: "r" }, "BCM"), h("th", { class: "r" }, "Late receipts"), h("th", {}, "Ticket nos."))),
    h("tbody", {}, R.rows.length ? null : h("tr", {}, h("td", { colspan: dims.length + 5, class: "muted" }, "No trip tickets in this period.")), R.rows.map((g) => h("tr", {}, ...g.keys.map((k) => h("td", {}, k || "—")), h("td", { class: "r" }, fmt(g.trips)), h("td", { class: "r" }, fmt(g.wmt)), h("td", { class: "r" }, g.bcm ? fmt(g.bcm, 1) : ""), h("td", { class: "r" }, g.late || ""), h("td", {}, range(g.nos))))),
    h("tfoot", {}, h("tr", {}, h("th", { colspan: Math.max(1, dims.length) }, `Total · ${R.rows.length} line(s)`), h("th", { class: "r" }, fmt(R.tot.trips)), h("th", { class: "r" }, fmt(R.tot.wmt)), h("th", { class: "r" }, R.tot.bcm ? fmt(R.tot.bcm, 1) : ""), h("th", { class: "r" }, R.tot.late || ""), h("th", {}, ""))));
  const draw = () => {
    save(); drawPicks();
    const T = tickets(), R = summarize(T, dims);
    sum.replaceChildren(h("b", {}, `${fmt(R.tot.trips)} trip(s)`), ` · ${fmt(R.tot.wmt)} WMT`, R.tot.bcm ? ` · ${fmt(R.tot.bcm, 1)} BCM` : "", R.tot.late ? ` · ${R.tot.late} late receipt(s)` : "", ` · ${R.rows.length} line(s)`);
    box.replaceChildren(table(R));
  };
  const print = () => { const R = summarize(tickets(), dims); if (!R.rows.length) return toast("No trip tickets in this period", true);
    printView(h("div", { class: "rep wide" }, letterhead("TRIP TICKET SUMMARY", `${from.value || "start"} to ${to.value || "today"} · grouped by ${dims.map(label).join(", ") || "nothing (grand total)"}${voids.value === "live" ? "" : voids.value === "all" ? " · void tickets included" : " · void tickets only"}`), table(R), signs())); };
  const excel = async () => { const R = summarize(tickets(), dims); if (!R.rows.length) return toast("No trip tickets in this period", true);
    const X = await xl(), wb = new X.Workbook(), ws = wb.addWorksheet("Summary");
    ws.addRow([`Trip ticket summary ${from.value} to ${to.value}`]); ws.addRow([]);
    const hd = ws.addRow([...dims.map(label), "Trips", "WMT", "BCM", "Late receipts", "Ticket nos."]); hd.font = { bold: true };
    for (const g of R.rows) ws.addRow([...g.keys, g.trips, g.wmt, g.bcm || null, g.late || null, range(g.nos)]);
    const ft = ws.addRow([...dims.map((_, i) => (i ? "" : "Total")), R.tot.trips, R.tot.wmt, R.tot.bcm || null, R.tot.late || null, ""]); ft.font = { bold: true };
    ws.columns.forEach((c) => (c.width = 16)); ws.views = [{ state: "frozen", ySplit: 3 }];
    download(`Trip_ticket_summary_${from.value}_${to.value}.xlsx`, await wb.xlsx.writeBuffer()); };
  for (const el of [from, to, voids]) el.addEventListener("change", draw);
  root.append(card("Trip ticket summary", h("div", { class: "bar" }, "From", from, "to", to, voids, btn("Print", print, "primary"), btn("Excel", excel)), presets, picks, sum, box,
    h("p", { class: "muted small" }, "Counted by production date. Tick the fields to group by; untick all for a grand total.")));
  draw();
}
