// Supply Chain page: Fuel (summary with FIFO cost, transactions) and Warehouse (being set up).
import * as DB from "./db.js";
import { h, card, btn } from "./ui.js";
import { listView } from "./list.js";
import { formSheet } from "./forms.js";
import { today, n0, n2, isNum } from "./util.js";
import { kpiCards, section } from "./prodcharts.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
const IN = new Set(["Beginning", "Delivery", "Borrowed", "Adjustment"]), OUT = new Set(["Issuance", "External issuance", "Returned (payment)"]);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const peso = (x) => "₱" + n0(x);
const depotName = (id) => DB.get("fuel_tank", id)?.name || "Not recorded";
/** who received the fuel: equipment, sea craft or other fuel user */
export const takerOf = (r) => DB.get("equipment_unit", r.unit_id)?.unit_no || DB.get("craft", r.craft_id)?.name || DB.get("fuel_consumer", r.consumer_id)?.name || r.unit_code || "";
/** The site is one fuel pool (depots and in-house craft tanks together): transfers move fuel inside the pool and do not change it.
 *  in  - Beginning, Delivery (incl. arrival ROB of in-house crafts), Borrowed, Adjustment;  out - Issuance, External issuance, Returned. */
const isIn = (r) => IN.has(r.txn_type), isOut = (r) => OUT.has(r.txn_type);
/** fuel used: issuances to equipment, other users and sea crafts, and the in-house crafts' own daily use */
const isUse = (r) => r.txn_type === "Issuance";
/** litres taken off a metered issuance by the measurement correction (flowmeter and pails) */
const corr = (r) => (isNum(r.metered_l) ? +r.metered_l - (+r.liters || 0) : 0);

/** FIFO cost over the whole site: receipts form batches at their own price; outflows take the oldest batch first.
 *  A receipt with no price (adjustment, fuel of unknown source) takes the last delivery price. Litres issued when no batch is left are costed at the last price and counted as short. */
export function fifo(rows) {
  const L = [...rows].sort((a, b) => String(a.txn_date).localeCompare(String(b.txn_date)) || (isIn(b) ? 1 : 0) - (isIn(a) ? 1 : 0) || String(a.txn_time || "").localeCompare(String(b.txn_time || "")));
  const Q = [], cost = {}; let short = 0, lastP = 0;
  for (const r of L) {
    const q = +r.liters || 0;
    if (isIn(r)) { const p = isNum(r.price_php) && +r.price_php > 0 ? +r.price_php : lastP; if (isNum(r.price_php) && +r.price_php > 0) lastP = +r.price_php; Q.push({ q, p }); continue; }
    if (!isOut(r)) continue;
    let need = q, c = 0;
    while (need > 1e-9 && Q.length) { const b = Q[0], take = Math.min(b.q, need); c += take * b.p; b.q -= take; need -= take; if (b.q <= 1e-9) Q.shift(); }
    if (need > 1e-9) { c += need * (+r.price_php || lastP); short += need; }
    cost[r.id] = { cost: c, short: need > 1e-9 ? need : 0 };
  }
  return { cost, short, left: Q.reduce((s, b) => s + b.q, 0) };
}

function summary(root) {
  const all = () => DB.live("fuel_txn");
  const last = all().reduce((m, r) => (r.txn_date > m ? r.txn_date : m), "") || today();
  const from = h("input", { type: "date", value: pref("fuel_from", last.slice(0, 4) + "-01-01") }), to = h("input", { type: "date", value: pref("fuel_to", last) });
  const body = h("div", {});
  for (const [el, k] of [[from, "fuel_from"], [to, "fuel_to"]]) el.onchange = () => { setPref(k, el.value); draw(); };
  const tbl = (cols, rows, right = 1) => h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, cols.map((x, i) => h("th", { class: i >= right ? "r" : "" }, x)))),
    h("tbody", {}, rows.map((r) => h("tr", {}, r.map((x, i) => h("td", { class: i >= right ? "r" : "" }, x)))))));
  const draw = () => {
    const A = all(), F = fifo(A), inR = (r) => (!from.value || r.txn_date >= from.value) && (!to.value || r.txn_date <= to.value), R = A.filter(inR);
    if (!A.length) return body.replaceChildren(h("p", { class: "muted" }, "No fuel transactions yet. Add them under Transactions."));
    const sum = (f) => R.filter(f).reduce((s, r) => s + (+r.liters || 0), 0), cst = (f) => R.filter(f).reduce((s, r) => s + (F.cost[r.id]?.cost || 0), 0);
    const recv = sum(isIn), iss = sum(isUse), ext = sum((r) => r.txn_type === "External issuance"), ret = sum((r) => r.txn_type === "Returned (payment)");
    const issCost = cst(isUse), shortL = R.reduce((s, r) => s + (F.cost[r.id]?.short || 0), 0), flagged = R.filter((r) => r.flag);
    // site balance up to the To date
    const upTo = A.filter((r) => !to.value || r.txn_date <= to.value), tot = (L, f) => L.filter(f).reduce((x, r) => x + (+r.liters || 0), 0);
    const ty = (t) => tot(upTo, (r) => r.txn_type === t), craftUse = tot(upTo, (r) => isUse(r) && !r.depot_id && r.craft_id && !r.unit_id && !r.consumer_id && !isNum(r.metered_l));
    const sIn = tot(upTo, isIn), sOut = tot(upTo, isOut), metered = upTo.filter((r) => isNum(r.metered_l)).reduce((x, r) => x + +r.metered_l, 0), corrL = upTo.reduce((x, r) => x + corr(r), 0);
    const corrR = R.reduce((x, r) => x + corr(r), 0);
    const months = {}; for (const r of R) { const k = r.txn_date.slice(0, 7), m = months[k] ||= { recv: 0, iss: 0, ext: 0, cost: 0 }, q = +r.liters || 0;
      if (isIn(r)) m.recv += q; if (isUse(r)) { m.iss += q; m.cost += F.cost[r.id]?.cost || 0; } if (r.txn_type === "External issuance") m.ext += q; }
    const byType = {}; for (const r of R.filter(isUse)) { const u = DB.get("equipment_unit", r.unit_id), k = u ? u.equip_type.replace(/_/g, " ") : r.craft_id ? "sea craft" : DB.get("fuel_consumer", r.consumer_id)?.kind || "not recorded";
      const o = byType[k] ||= { l: 0, c: 0, n: new Set() }; o.l += +r.liters || 0; o.c += F.cost[r.id]?.cost || 0; o.n.add(takerOf(r)); }
    body.replaceChildren(
      kpiCards([{ label: "Received", value: n0(recv), unit: "L", sub: "deliveries (incl. arrival ROB of in-house crafts), beginning, borrowed, adjustments" }, { label: "Issued (used)", value: n0(iss), unit: "L", sub: `equipment, other users and the crafts' daily use · FIFO ${peso(issCost)}` },
        { label: "Average cost", value: iss ? n2(issCost / iss) : "–", unit: "PHP/L", sub: "FIFO, issued fuel" }, { label: "External issuance", value: n0(ext), unit: "L", sub: `returned to lenders ${n0(ret)} L` },
        { label: "Measurement correction", value: n0(corrR), unit: "L", sub: metered ? `flowmeter and pails: ${n2((corrL / metered) * 100)}% off metered issuances` : "flowmeter and pails" },
        { label: "Site book stock", value: n0(sIn - sOut), unit: "L", sub: `as of ${to.value || "today"}`, tone: sIn - sOut < -0.5 ? "bad" : "" },
        shortL > 0.5 ? { label: "Issued without stock", value: n0(shortL), unit: "L", sub: "FIFO ran out before the next delivery", tone: "bad" } : null,
        { label: "Rows to review", value: n0(flagged.length), sub: "see the list below", tone: flagged.length ? "bad" : "good" }]),
      section("Site balance", `One fuel pool for the whole site (depots and in-house craft tanks), up to ${to.value || "today"}. Transfers are not counted.`, null,
        tbl(["Item", "Litres"], [["Beginning stock", n0(ty("Beginning"))], ["Deliveries (incl. arrival ROB of in-house crafts)", n0(ty("Delivery"))], ["Borrowed", n0(ty("Borrowed"))], ["Adjustments", n0(ty("Adjustment"))],
          [h("b", {}, "Total in"), h("b", {}, n0(sIn))], ["Issued from depots, as metered", n0(metered)], ["Measurement correction (flowmeter and pails)", "−" + n0(corrL)],
          ["Issued from depots, corrected", n0(ty("Issuance") - craftUse)], ["In-house crafts' daily use (incl. closing ROB)", n0(craftUse)], ["External issuance", n0(ty("External issuance"))], ["Returned to lenders", n0(ty("Returned (payment)"))],
          [h("b", {}, "Total out"), h("b", {}, n0(sOut))], [h("b", {}, "Book stock"), h("b", {}, n0(sIn - sOut))]])),
      section("By month", "", null, tbl(["Month", "Received (L)", "Issued (L)", "External (L)", "FIFO cost of issued", "PHP/L"],
        Object.keys(months).sort().map((k) => { const m = months[k]; return [`${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}`, n0(m.recv), n0(m.iss), n0(m.ext), peso(m.cost), m.iss ? n2(m.cost / m.iss) : "–"]; }))),
      section("Issued by equipment type", "", null, tbl(["Type", "Units", "Issued (L)", "FIFO cost", "% of issued"],
        Object.entries(byType).sort((a, b) => b[1].l - a[1].l).map(([k, o]) => [k[0].toUpperCase() + k.slice(1), o.n.size, n0(o.l), peso(o.c), iss ? Math.round((o.l / iss) * 100) + "%" : "–"]))),
      section("Rows to review", "Flagged on import or entry: fix the row, then clear its Review flag", null, flagged.length ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Date", "Transaction", "Depot", "To / taker", "Litres", "Flag", ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, flagged.slice(0, 300).map((r) => h("tr", {}, h("td", {}, r.txn_date), h("td", {}, r.txn_type), h("td", {}, r.depot_id ? depotName(r.depot_id) : DB.get("craft", r.craft_id)?.name || ""),
          h("td", {}, r.to_depot_id ? depotName(r.to_depot_id) : takerOf(r)), h("td", { class: "r" }, n2(+r.liters || 0)), h("td", {}, r.flag), h("td", {}, btn("Edit", () => formSheet("fuel_txn", r), "small"))))))) : h("p", { class: "muted" }, "Nothing to review.")),
      h("p", { class: "muted small" }, "FIFO runs over the whole site from the first record: each receipt is a batch at its own price, and issues, external issues and returns take the oldest batch first. Transfers do not change stock or cost. Where a row has a Quantity as metered, its Quantity is the metered figure after the measurement correction."));
  };
  root.append(h("div", { class: "dash" }, section("Fuel summary", "Diesel received, issued and costed (FIFO)", h("div", { class: "row" }, h("label", { class: "row" }, "From ", from), h("label", { class: "row" }, " To ", to)), body)));
  draw();
  DB.subscribe((t) => { if (root.isConnected && ["fuel_txn", "fuel_tank", "equipment_unit", "craft", "fuel_consumer"].includes(t)) draw(); });
}

function txns(root) {
  root.append(card("Fuel transactions", h("p", { class: "muted small" }, "One row per movement. Delivery: supplier to a depot, or to a sea craft when there is no depot (also the arrival ROB of an in-house craft). Issuance: depot to equipment, sea craft or other fuel user; with no depot it is an in-house craft's own daily use. External issuance: lent or given outside CPC. Borrowed, Returned (payment), Adjustment. Transfer: a move inside the site; it does not change the site stock."),
    listView("fuel_txn", { sort: (a, b) => String(b.txn_date).localeCompare(String(a.txn_date)) || String(b.txn_time || "").localeCompare(String(a.txn_time || "")),
      defaults: () => ({ txn_date: today(), txn_type: "Issuance" }), next: true, colFilter: true, form: { keep: ["txn_date", "txn_type", "depot_id", "issued_by"] },
      imp: { note: "One row per fuel movement. Equipment by asset number (old code); sea craft, depot, supplier and other fuel user by name." } })));
}

export function supplyPage(root) {
  const MODS = [["fuel", "Fuel"], ["wh", "Warehouse"]], SUB = [["sum", "Summary"], ["txn", "Transactions"]];
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => {
    const m = MODS.some((x) => x[0] === pref("scm_mod", "fuel")) ? pref("scm_mod", "fuel") : "fuel";
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("scm_mod", k); draw(); } }, l)));
    const pane = h("div", {}); body.replaceChildren(pane);
    if (m === "wh") return pane.append(card("Warehouse", h("p", { class: "muted" }, "Warehouse is being set up: items, stock on hand, receipts and issues will be recorded here.")));
    const s = SUB.some((x) => x[0] === pref("fuel_sub", "sum")) ? pref("fuel_sub", "sum") : "sum";
    const st = h("div", { class: "tabs sub" }, SUB.map(([k, l]) => h("button", { class: k === s ? "on" : "", onclick: () => { setPref("fuel_sub", k); draw(); } }, l)));
    const inner = h("div", {}); pane.append(st, inner);
    if (s === "sum") summary(inner); else txns(inner);
  };
  root.append(tabs, body); draw();
}
