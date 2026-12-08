import { dashOnly, entryOnly } from "./access.js";
// Supply Chain page: Fuel (summary with FIFO cost, transactions) and Warehouse (being set up).
import * as DB from "./db.js";
import { h, card, btn } from "./ui.js";
import { listView } from "./list.js";
import { reportsPage } from "./reports.js";
import { formSheet } from "./forms.js";
import { today, n0, n2, isNum } from "./util.js";
import { kpiCards, section, panel, panelT, seg, donut, bars, lines, legend, C, yearNow, onYear, monthRange, monthLabel, pickbar } from "./prodcharts.js";
import { ODO } from "./eur.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
export const IN = new Set(["Beginning", "Delivery", "Borrowed", "Adjustment"]);
export const OUT = new Set(["Issuance", "External issuance", "Returned (payment)"]);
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

/** consumption group of an issuance: equipment type, sea craft, or the kind of other fuel user */
const cap1 = (x) => x.charAt(0).toUpperCase() + x.slice(1);
export function groupOf(r) {
  const u = DB.get("equipment_unit", r.unit_id);
  if (u) return cap1(String(u.equip_type || "other").replace(/_/g, " "));
  if (r.craft_id) return DB.get("craft", r.craft_id)?.ownership === "In-house" || !r.depot_id ? "Sea craft (in-house)" : "Sea craft (chartered / other)";
  const k = DB.get("fuel_consumer", r.consumer_id)?.kind; return k ? cap1(k) : "Not recorded";
}

/** Fuel consumption dashboard: issued litres and FIFO cost by equipment type, by month, by unit, with L/h and km/L where the EUR has hours or km */
function dashboard(root) {
  const all = () => DB.live("fuel_txn");
  const last = all().reduce((m, r) => (r.txn_date > m ? r.txn_date : m), "") || today();
  const Y0 = yearNow(), yr = (y) => [`${y}-01-01`, `${y}-12-31`];
  const from = h("input", { type: "date", value: pref("fueld_from", yr(Y0)[0]) }), to = h("input", { type: "date", value: pref("fueld_to", yr(Y0)[1]) });
  const grp = h("select", {}), body = h("div", {});
  let pickM = "", view = pref("fueld_view", "l");   // month picked on a chart; measure on the type chart (l litres, c cost, u litres per unit)
  const setRange = (a, b) => { from.value = a; to.value = b; setPref("fueld_from", a); setPref("fueld_to", b); };
  const pickMonth = (k) => { if (pickM === k) { pickM = ""; setRange(...yr(k.slice(0, 4))); } else { pickM = k; setRange(...monthRange(k)); } draw(); };
  const pickType = (g) => { grp.value = grp.value === g ? "" : g; setPref("fueld_grp", grp.value); draw(); };
  onYear(root, (y) => { pickM = ""; setRange(...yr(y)); draw(); });
  const tbl = (cols, rows, right = 1, foot) => h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, cols.map((x, i) => h("th", { class: i >= right ? "r" : "" }, x)))),
    h("tbody", {}, rows.map((r) => h("tr", {}, r.map((x, i) => h("td", { class: i >= right ? "r" : "" }, x))))), foot ? h("tfoot", {}, h("tr", {}, foot.map((x, i) => h("td", { class: i >= right ? "r" : "" }, h("b", {}, x))))) : ""));
  const draw = () => {
    const A = all(), F = fifo(A), inR = (r) => (!from.value || r.txn_date >= from.value) && (!to.value || r.txn_date <= to.value);
    const ISS = A.filter((r) => isUse(r) && inR(r));
    const groups = [...new Set(ISS.map(groupOf))].sort(), g0 = grp.value || pref("fueld_grp", "");
    grp.replaceChildren(h("option", { value: "" }, "All types"), ...groups.map((x) => h("option", { value: x, selected: x === g0 }, x)));
    const R = ISS.filter((r) => !grp.value || groupOf(r) === grp.value);
    if (!R.length) return body.replaceChildren(h("p", { class: "muted" }, "No fuel issued in this period."));
    // EUR hours and km per unit in the same period
    const hrs = {}, km = {};
    for (const e of DB.live("eur")) { if ((from.value && e.eur_date < from.value) || (to.value && e.eur_date > to.value)) continue;
      const u = DB.get("equipment_unit", e.unit_id), odo = ODO.has(u?.equip_type);
      const x = isNum(e.actual_hours) && +e.actual_hours > 0 ? +e.actual_hours : !odo && isNum(e.smr_total) ? +e.smr_total : 0; hrs[e.unit_id] = (hrs[e.unit_id] || 0) + x;
      if (odo && isNum(e.km_run)) km[e.unit_id] = (km[e.unit_id] || 0) + +e.km_run; }
    const z = () => ({ l: 0, c: 0, n: 0, units: new Set(), days: new Set(), h: 0, hl: 0, k: 0, kl: 0 });
    const tot = z(), byG = {}, byU = {}, byM = {}, byGM = {}, byD = {};
    for (const r of R) { const g = groupOf(r), q = +r.liters || 0, c = F.cost[r.id]?.cost || 0, key = r.unit_id || r.craft_id || r.consumer_id || r.unit_code || "?", m = r.txn_date.slice(0, 7);
      for (const o of [tot, byG[g] ||= z(), byU[key] ||= Object.assign(z(), { g, r }), byM[m] ||= z(), (byGM[g] ||= {})[m] ||= z()]) { o.l += q; o.c += c; o.n++; o.units.add(key); o.days.add(r.txn_date); }
      const d = r.dept || "Not recorded", od = byD[d] ||= z(); od.l += q; od.c += c; }
    // fuel rates: only units with both fuel and EUR hours / km in the period
    for (const [k, o] of Object.entries(byU)) { const g = byG[o.g];
      if (hrs[k] > 0) { o.h = hrs[k]; o.hl = o.l; g.h += hrs[k]; g.hl += o.l; tot.h += hrs[k]; tot.hl += o.l; }
      if (km[k] > 0) { o.k = km[k]; o.kl = o.l; g.k += km[k]; g.kl += o.l; tot.k += km[k]; tot.kl += o.l; } }
    const lph = (o) => (o.h > 0 ? n2(o.hl / o.h) : "–"), kpl = (o) => (o.kl > 0 ? n2(o.k / o.kl) : "–");
    const G = Object.entries(byG).sort((a, b) => b[1].l - a[1].l), MS = Object.keys(byM).sort(), mlab = (k) => `${MON[+k.slice(5) - 1]} ${k.slice(2, 4)}`;
    const top = G.slice(0, 6).map(([k]) => k), colors = C;
    const YG = {}; for (const r of A.filter((r) => isUse(r) && r.txn_date.startsWith((from.value || today()).slice(0, 4)) && (!grp.value || groupOf(r) === grp.value))) { const g = groupOf(r), k = r.txn_date.slice(0, 7); (YG[g] ||= {})[k] = (YG[g][k] || 0) + (+r.liters || 0); }
    const trendS = top.map((g, i) => ({ name: g, color: colors[i], get: (m) => YG[g]?.[m.k] || 0 }));
    const units = Object.entries(byU).sort((a, b) => b[1].l - a[1].l), nm = (k, o) => takerOf(o.r) || k;
    // month charts show the whole year (so a picked month can be cleared from the chart)
    const Y = (from.value || today()).slice(0, 4), YM = {};
    for (const r of A.filter((r) => isUse(r) && r.txn_date.startsWith(Y) && (!grp.value || groupOf(r) === grp.value))) { const o = YM[r.txn_date.slice(0, 7)] ||= { l: 0, c: 0 }; o.l += +r.liters || 0; o.c += F.cost[r.id]?.cost || 0; }
    const YMS = Object.keys(YM).sort(), mOpt = { onPick: (m) => pickMonth(m.k), isPicked: (m) => !pickM || pickM === m.k };
    const VV = { l: [(o) => o.l, "L", "Litres"], c: [(o) => o.c, "PHP", "FIFO cost"], u: [(o) => o.l / o.units.size, "L/unit", "Litres per unit"] }, [vf, vu] = VV[view];
    const pal = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
    const dItems = G.slice(0, 5).map(([k, o], i) => ({ key: k, label: k, value: o.l, color: pal[i] }));
    if (G.length > 5) dItems.push({ key: "", label: "Other types", value: G.slice(5).reduce((a, [, o]) => a + o.l, 0), color: pal[5] });
    body.replaceChildren(
      kpiCards([{ label: "Fuel issued", value: n0(tot.l), unit: "L", sub: `${n0(tot.units.size)} units / users · ${n0(tot.n)} issuances` },
        { label: "FIFO cost", value: peso(tot.c), sub: `${n2(tot.c / tot.l)} PHP/L` },
        { label: "Average per day", value: n0(tot.l / Math.max(1, tot.days.size)), unit: "L", sub: `${tot.days.size} days with issuances` },
        { label: "Fuel rate (EUR hours)", value: lph(tot), unit: "L/h", sub: tot.h ? `${n0(tot.hl)} L over ${n0(tot.h)} h, units with EUR` : "no EUR hours in the period" },
        tot.k ? { label: "Distance per litre", value: kpl(tot), unit: "km/L", sub: `${n0(tot.k)} km, odometer units with EUR` } : null,
        { label: "Top type", value: G[0][0], sub: `${n0(G[0][1].l)} L · ${Math.round((G[0][1].l / tot.l) * 100)}% of issued` }]),
      pickbar([pickM && [monthLabel(pickM), () => pickMonth(pickM)], grp.value && [grp.value, () => pickType(grp.value)]]),
      h("div", { class: "cgrid" },
        panelT("Fuel by equipment type", "Click a bar to filter the page to that type", seg([["l", "Litres"], ["c", "Cost"], ["u", "Per unit"]], view, (v) => { view = v; setPref("fueld_view", v); draw(); }),
          bars([...G.slice(0, 8).map(([k, o]) => ({ label: k.length > 10 ? k.slice(0, 9) + "\u2026" : k, k, o })), ...(G.length > 8 ? [{ label: "Others", k: "", o: G.slice(8).reduce((a, [, o]) => ({ l: a.l + o.l, c: a.c + o.c, units: new Set([...a.units, ...o.units]) }), { l: 0, c: 0, units: new Set() }) }] : [])], [{ name: VV[view][2], color: C[0], get: (m) => vf(m.o) }], vu, n0, null, { onPick: (m) => m.k && pickType(m.k), isPicked: (m) => grp.value === m.k })),
        panel("Share of fuel issued", "Litres by type; click a slice to filter", donut(dItems, n0(tot.l / 1000) + "k", "litres", n0, { onPick: (x) => x.key && pickType(x.key), isPicked: (x) => grp.value === x.key })),
        panelT(`Monthly consumption, ${Y}`, "Click a month to filter; click again to clear", seg([["l", "Litres"], ["c", "Cost"]], view === "c" ? "c" : "l", (v) => { view = v; setPref("fueld_view", v); draw(); }),
          bars(YMS.map((k) => ({ label: monthLabel(k).slice(0, 3), k, o: YM[k] })), [{ name: view === "c" ? "FIFO cost" : "Litres", color: C[1], get: (m) => (view === "c" ? m.o.c : m.o.l) }], view === "c" ? "PHP" : "L", n0, null, mOpt)),
        panel("Monthly trend by type", "Top types, litres per month; click a month to filter", lines(YMS.map((k) => ({ label: mlab(k), k })), trendS, "L", n0, mOpt), legend(trendS.map((x) => [x.color, x.name])))),
      section("Consumption by equipment type", "L/h uses EUR hours (actual, or SMR for hour-meter units); km/L uses the EUR KM run. Only units with both fuel and EUR in the period count toward the rates.", null,
        tbl(["Type", "Units / users", "Issuances", "Litres", "% of issued", "FIFO cost", "PHP/L", "L per unit", "L/h", "km/L"],
          G.map(([k, o]) => [k, o.units.size, n0(o.n), n0(o.l), Math.round((o.l / tot.l) * 100) + "%", peso(o.c), n2(o.c / o.l), n0(o.l / o.units.size), lph(o), kpl(o)]), 1,
          ["All types", tot.units.size, n0(tot.n), n0(tot.l), "100%", peso(tot.c), n2(tot.c / tot.l), n0(tot.l / tot.units.size), lph(tot), kpl(tot)])),
      section("By month and type", "Litres", null, tbl(["Type", ...MS.map(mlab), "Total"],
        G.map(([k, o]) => [k, ...MS.map((m) => (byGM[k]?.[m] ? n0(byGM[k][m].l) : "–")), n0(o.l)]), 1, ["All types", ...MS.map((m) => n0(byM[m].l)), n0(tot.l)])),
      section("Top 20 consumers", "Units and users with the most fuel issued", null, tbl(["Unit / user", "Type", "Issuances", "Litres", "FIFO cost", "EUR hours", "L/h", "km/L"],
        units.slice(0, 20).map(([k, o]) => [nm(k, o), o.g, n0(o.n), n0(o.l), peso(o.c), o.h ? n0(o.h) : "–", lph(o), kpl(o)]))),
      section("By department", "", null, tbl(["Department", "Litres", "% of issued", "FIFO cost"],
        Object.entries(byD).sort((a, b) => b[1].l - a[1].l).map(([k, o]) => [k, n0(o.l), Math.round((o.l / tot.l) * 100) + "%", peso(o.c)]))));
  };
  for (const [el, k] of [[from, "fueld_from"], [to, "fueld_to"], [grp, "fueld_grp"]]) el.onchange = () => { setPref(k, el.value); draw(); };
  root.append(h("div", { class: "dash" }, section("Fuel consumption dashboard", "Diesel issued by equipment type, unit and month (FIFO cost)", h("div", { class: "row" }, h("label", { class: "row" }, "From ", from), h("label", { class: "row" }, " To ", to), " ", grp), body)));
  draw();
  DB.subscribe((t) => { if (root.isConnected && ["fuel_txn", "eur", "equipment_unit", "craft", "fuel_consumer"].includes(t)) draw(); });
}

function txns(root) {
  root.append(card("Fuel transactions", h("p", { class: "muted small" }, "One row per movement. Delivery: supplier to a depot, or to a sea craft when there is no depot (also the arrival ROB of an in-house craft). Issuance: depot to equipment, sea craft or other fuel user; with no depot it is an in-house craft's own daily use. External issuance: lent or given outside CPC. Borrowed, Returned (payment), Adjustment. Transfer: a move inside the site; it does not change the site stock."),
    listView("fuel_txn", { sort: (a, b) => String(b.txn_date).localeCompare(String(a.txn_date)) || String(b.txn_time || "").localeCompare(String(a.txn_time || "")),
      defaults: () => ({ txn_date: today(), txn_type: "Issuance" }), next: true, colFilter: true, form: { keep: ["txn_date", "txn_type", "depot_id", "issued_by"] },
      imp: { note: "One row per fuel movement. Equipment by asset number (old code); sea craft, depot, supplier and other fuel user by name." } })));
}

export function supplyPage(root) {
  const top = dashOnly(), MODS = top || entryOnly() ? [["fuel", "Fuel"]] : [["fuel", "Fuel"], ["wh", "Warehouse"]], SUB = top ? [["dash", "Dashboard"]] : entryOnly() ? [["txn", "Transactions"]] : [["dash", "Dashboard"], ["sum", "Summary"], ["txn", "Transactions"], ["rep", "Output"]];
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => {
    const m = MODS.some((x) => x[0] === pref("scm_mod", "fuel")) ? pref("scm_mod", "fuel") : "fuel";
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("scm_mod", k); draw(); } }, l)));
    const pane = h("div", {}); body.replaceChildren(pane);
    if (m === "wh") return pane.append(card("Warehouse", h("p", { class: "muted" }, "Warehouse is being set up: items, stock on hand, receipts and issues will be recorded here.")));
    const s = SUB.some((x) => x[0] === pref("fuel_sub", "dash")) ? pref("fuel_sub", "dash") : SUB[0][0];
    const st = h("div", { class: "tabs sub" }, SUB.map(([k, l]) => h("button", { class: k === s ? "on" : "", onclick: () => { setPref("fuel_sub", k); draw(); } }, l)));
    const inner = h("div", {}); pane.append(st, inner);
    if (s === "dash") { dashboard(inner); if (top) summary(inner); } else if (s === "sum") summary(inner); else if (s === "rep") reportsPage(inner, "supply"); else txns(inner);
  };
  root.append(tabs, body); draw();
}
