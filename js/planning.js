// Planning (v0.2.63): the previous year is the baseline; the plan year gets an Operations Plan (monthly targets), a Resource Plan derived from it,
// and the three annual programs: ASDMP (social development), AEPEP (environment) and ASHP (safety and health).
// Monthly targets live in plan_target (the Executive Dashboard reads them). Peso budgets live in plan_budget / plan_cost, which the server shows only to
// Admin, OM, RMM and the superintendent of the program's department.
import { prodRows, tfOf, dsrTf, shipAlloc, inHouse } from "./tf.js";
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast, confirmBox } from "./ui.js";
import { listView } from "./list.js";
import { kpiCards, bars, panelT, legend, C } from "./prodcharts.js";
import { typeKpis } from "./eur.js";
import { toPdf, toXlsx } from "./reports.js";
import { canEdit } from "./access.js";
import { GEO } from "./geo.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0"), num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–"), n2 = (x) => (isFinite(x) ? x.toFixed(2) : "–");
const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
const K = { ore: "Ore mined (WMT)", lim: "Limonite (WMT)", mar: "Marginal (WMT)", sap: "Saprolite (WMT)", waste: "Waste (WMT)", ship: "Ore shipped (WMT)", shipN: "Shipments (no.)", op: "Operating month", fmine: "Fuel: mine (L)", fmar: "Fuel: marine (L)", mh: "Man-hours" };
const planYear = () => +pref("plan_year", String(new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear()));
const months = (y) => MON.map((l, i) => ({ p: `${y}-${pad(i + 1)}`, label: l, days: new Date(y, i + 1, 0).getDate() }));

/* ---------- baseline: the actuals of a year ---------- */
export function baseline(B) {
  const M = Object.fromEntries(months(B).map((m) => [m.p, { ...m, ore: 0, lim: 0, mar: 0, sap: 0, un: 0, waste: 0, ship: 0, shipN: 0, own: 0, mine: 0, marine: 0, mh: 0 }]));
  for (const r of prodRows()) { const x = M[String(r.period || "").slice(0, 7)]; if (!x) continue;
    const lim = num(r.limonite_wmt), sap = num(r.saprolite_wmt), mar = num(r.transition_wmt) + num(r.lowgrade_wmt), ore = num(r.ore_wmt) || lim + sap + mar;
    x.ore += ore; x.lim += lim; x.sap += sap; x.mar += mar; x.un += Math.max(0, ore - lim - sap - mar); x.waste += num(r.waste_wmt) + num(r.topsoil_wmt); if (inHouse(r)) x.own += ore + num(r.waste_wmt) + num(r.topsoil_wmt); }
  let shipT = 0, shipN = 0;
  for (const a of shipAlloc()) { const x = M[a.p]; if (!x) continue; x.ship += a.wmt; shipT += a.wmt; if (a.last) { x.shipN++; shipN++; } }
  for (const r of DB.live("fuel_txn")) { const x = M[String(r.txn_date).slice(0, 7)]; if (!x || r.txn_type !== "Issuance") continue; if (r.craft_id) x.marine += num(r.liters); else x.mine += num(r.liters); }
  for (const r of DB.live("safety_monthly")) { const x = M[String(r.period || "").slice(0, 7)]; if (x) x.mh += num(r.manhours); }
  const L = Object.values(M), op = L.filter((m) => m.ore + m.waste > 0), s = (f, A = L) => A.reduce((a, m) => a + f(m), 0);
  const T = { ore: s((m) => m.ore), lim: s((m) => m.lim), mar: s((m) => m.mar), sap: s((m) => m.sap), un: s((m) => m.un), waste: s((m) => m.waste), own: s((m) => m.own), mine: s((m) => m.mine), marine: s((m) => m.marine), mh: s((m) => m.mh), ship: shipT, shipN, days: s((m) => m.days, op) };
  const eq = typeKpis(`${B}-01-01`, `${B}-12-31`);
  return { B, M, L, op, T, eq, moved: T.ore + T.waste, sr: T.waste / T.ore, orePerDay: T.ore / T.days, avgShip: shipN ? shipT / shipN : NaN,
    mineRate: T.own > 0 ? T.mine / T.own : NaN, ownShare: T.ore + T.waste > 0 ? T.own / (T.ore + T.waste) : NaN, marineRate: shipT ? T.marine / shipT : NaN, mhRate: T.mh ? T.mh / (T.ore + T.waste) : NaN, has: T.ore + T.waste > 0 };
}

/* ---------- plan_target and plan_param helpers ---------- */
const targets = (y) => { const o = {}; for (const r of DB.live("plan_target")) { const p = String(r.period || ""); if (p.startsWith(y + "-")) (o[p] ||= {})[r.kpi] = r; } return o; };
async function saveTargets(list) {   // [[period, kpi, value]]
  const cur = DB.live("plan_target"), ops = [];
  for (const [p, k, v] of list) { const ex = cur.find((r) => r.period === p && r.kpi === k); if (ex ? num(ex.target) === num(v) : !num(v)) continue; ops.push([{ period: p, kpi: k, target: num(v) }, ex || null]); }
  if (ops.length) await DB.saveMany("plan_target", ops); return ops.length;
}
const param = (y, k, d) => { const r = DB.live("plan_param").find((x) => +x.year === +y && x.key === k); return r && r.value !== "" && r.value !== null && r.value !== undefined ? r.value : d; };
const setParam = (y, k, v) => DB.save("plan_param", { year: +y, key: k, value: String(v) }, DB.live("plan_param").find((x) => +x.year === +y && x.key === k) || null);
const ro = () => !canEdit("planning");
const numIn = (v, on, w = 96) => { const e = h("input", { type: "number", min: 0, step: "any", value: v || "", style: `width:${w}px;text-align:right`, disabled: ro() }); e.oninput = () => on(num(e.value)); return e; };

/* ---------- 1. Baseline ---------- */
function tfCard(B, redraw) {
  const cur = tfOf(B), d = dsrTf(B), nom = numIn(isFinite(cur.nominal) ? cur.nominal : 18, () => {}, 80), eff = numIn(isFinite(cur.effective) ? cur.effective : isFinite(d.tf) ? +d.tf.toFixed(2) : "", () => {}, 80);
  const save = async () => { try { await setParam(B, "ore_tf_nominal", nom.value || 0); await setParam(B, "ore_tf_effective", eff.value || 0); toast("Truck factor correction saved"); redraw(); } catch (e) { toast(e.message, true); } };
  return card(`${B} Truck Factor Correction`,
    h("p", { class: "muted small" }, `${B} production was recorded at a nominal truck factor. Ore tonnage on the dashboards, planning and reports is scaled by effective ÷ nominal; Monthly Production entries stay as recorded; waste is not scaled. ${cur.factor !== 1 ? `Now applied: ×${cur.factor.toFixed(4)}.` : "No correction applied."}`),
    h("div", { class: "bar" }, h("label", { class: "row" }, "Nominal WMT/truck ", nom), h("label", { class: "row" }, "Effective WMT/truck ", eff), ro() ? "" : btn("Save Correction", save, "primary"),
      isFinite(d.tf) ? h("span", { class: "muted small" }, `Draft surveys: ${d.tf.toFixed(2)} WMT/truck over ${d.n} complete shipment(s)`) : ""),
    d.list.length ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Shipment", "B/L WMT", "Surveyed WMT", "Truckloads", "WMT / truck", "Used"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, d.list.map((o) => h("tr", {}, [o.no, n0(o.bl), n0(o.w), n0(o.t), n2(o.tf), o.full ? "Yes" : "No: reports cover " + (o.bl ? Math.round((o.w / o.bl) * 100) + "%" : "–") + " of B/L"].map((x, i) => h("td", { class: i ? "r" : "" }, x))))))) : "");
}
function baselineTab(root, PY, redraw) {
  root.append(tfCard(PY - 1, redraw));
  const b = baseline(PY - 1);
  if (!b.has) return root.append(card(`${PY - 1} Baseline`, h("p", { class: "muted" }, `No ${PY - 1} production in the app yet. The baseline is built from Monthly Production, shipments, fuel and EUR of ${PY - 1}.`)));
  const pct = (a) => (b.T.ore ? Math.round((a / b.T.ore) * 100) + "%" : "–"), X = b.L;
  root.append(
    h("p", { class: "muted small" }, `${PY - 1} had no approved plan, so its actuals are the baseline for ${PY}. Figures are as recorded; fix the source entries if a month is incomplete.`),
    kpiCards([{ label: "Ore Mined", value: n0(b.T.ore), unit: "WMT", sub: `${b.op.length} operating month(s)` }, { label: "Waste", value: n0(b.T.waste), unit: "WMT", sub: `stripping ratio ${n2(b.sr)} : 1` },
      { label: "Ore per Operating Day", value: n0(b.orePerDay), unit: "WMT", sub: `${n0(b.T.days)} calendar days in operating months` }, { label: "Ore Mix", value: `${pct(b.T.lim)} / ${pct(b.T.mar)} / ${pct(b.T.sap)}`, sub: "limonite / marginal / saprolite" },
      { label: "Ore Shipped", value: n0(b.T.ship), unit: "WMT", sub: `${b.T.shipN} shipment(s) · avg ${n0(b.avgShip)} WMT` }, { label: "Mine Fuel Rate", value: n2(b.mineRate), unit: "L/WMT", sub: `${n0(b.T.mine)} L ÷ ${n0(b.T.own)} in-house WMT · contractors buy their own fuel` },
      { label: "Marine Fuel", value: n0(b.T.marine), unit: "L", sub: isFinite(b.marineRate) ? `${n2(b.marineRate)} L per WMT shipped` : "no shipments recorded" }, { label: "Man-hours", value: b.T.mh ? n0(b.T.mh) : "–", sub: b.T.mh ? `${n2(b.mhRate)} per WMT moved` : "no Safety reports" }]),
    h("div", { class: "cgrid" }, panelT(`Ore and Waste by Month, ${PY - 1}`, "WMT per month", "", bars(X, [{ name: "Ore", color: C[0], get: (m) => m.ore }, { name: "Waste", color: C[1], get: (m) => m.waste }], "WMT", n0), legend([[C[0], "Ore"], [C[1], "Waste"]])),
      panelT(`Fuel Issued by Month, ${PY - 1}`, "Litres, mine and marine", "", bars(X, [{ name: "Mine", color: C[1], get: (m) => m.mine }, { name: "Marine", color: C[2], get: (m) => m.marine }], "L", n0), legend([[C[1], "Mine"], [C[2], "Marine"]]))),
    card("Equipment Baseline", b.eq.length ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Type", "Units", "Operating h", "h per 1,000 WMT moved", "MA", "UA"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, b.eq.map((o) => h("tr", {}, [o.ty.replace(/_/g, " "), o.units, n0(o.opc), n2((o.opc / b.moved) * 1000), isFinite(o.MA) ? Math.round(o.MA) + "%" : "–", isFinite(o.UA) ? Math.round(o.UA) + "%" : "–"].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))))) : h("p", { class: "muted" }, `No ${PY - 1} EUR data.`),
      h("p", { class: "muted small" }, "Dump trucks are not in the 2026 EUR data, so they are not in this baseline.")));
}

/* ---------- 2. Operations Plan ---------- */
/** shippable ore for a plan year = remaining resource of the active blocks + the year's opening stock (the previous year's ending inventory) */
export function shippable(PY) {
  const res = DB.live("mine_block").filter((x) => x.active !== false).reduce((a, x) => a + num(x.resource_wmt), 0), open = DB.live("ore_stock_open").filter((x) => +x.year === +PY).reduce((a, x) => a + num(x.wmt), 0);
  return { res, open, total: res + open };
}
/** Maximum-production plan: mine the whole resource evenly per calendar day from m0 to m1; ship whole vessels of `vessel` WMT from s0 (v0 vessels in the first shipping month),
 *  the rest spread evenly to m1; a vessel moves to the next month when the stock would not cover it. Returns { ore: {mm: wmt}, n: {mm: vessels}, end } */
export function maximize(PY, { res, open, vessel, m0 = 3, m1 = 10, s0 = 4, v0 = 2 }) {
  const X = months(PY).filter((m, i) => i + 1 >= m0 && i + 1 <= m1), days = X.reduce((a, m) => a + m.days, 0), ore = {}, n = {};
  let acc = 0; X.forEach((m, i) => { const t = i === X.length - 1 ? res - acc : Math.round((res * m.days) / days); ore[m.p] = t; acc += t; });
  const SX = X.filter((m) => +m.p.slice(5) >= s0), total = vessel > 0 ? Math.floor((res + open) / vessel) : 0;
  if (SX.length) { n[SX[0].p] = Math.min(v0, total); const rest = SX.slice(1), left = total - n[SX[0].p]; rest.forEach((m, i) => (n[m.p] = Math.floor(left / rest.length) + (i < left % rest.length ? 1 : 0))); if (!rest.length) n[SX[0].p] = total; }
  let stock = open; X.forEach((m, i) => { stock += ore[m.p]; let k = n[m.p] || 0; while (k > 0 && stock < k * vessel) { k--; const nx = X[i + 1]; if (nx) n[nx.p] = (n[nx.p] || 0) + 1; } n[m.p] = k; stock -= k * vessel; });
  return { ore, n, end: stock };
}
function opsTab(root, PY, redraw) {
  const b = baseline(PY - 1), T = targets(PY), X = months(PY), has = Object.keys(T).length > 0, SH = shippable(PY);
  const anyClass = X.some((m) => [K.lim, K.mar, K.sap].some((k) => num(T[m.p]?.[k]?.target) > 0));
  let hold = param(PY, "mix_hold", anyClass ? "0" : "1") === "1", dirty = false;
  const G = X.map((m) => { const t = T[m.p] || {}, v = (k) => num(t[k]?.target); return { ...m, op: has ? v(K.op) > 0 || v(K.ore) + v(K.waste) > 0 : false, lim: v(K.lim), mar: v(K.mar), sap: v(K.sap), ore: v(K.ore), waste: v(K.waste), ship: v(K.ship), shipN: v(K.shipN) }; });
  const body = h("div", {}), gOre = h("input", { type: "number", step: "any", value: param(PY, "ore_change_pct", "0"), style: "width:70px" }), gW = h("input", { type: "number", step: "any", value: param(PY, "waste_change_pct", "0"), style: "width:70px" });
  const vIn = h("input", { type: "number", min: 0, max: 9, value: param(PY, "max_first_vessels", "2"), style: "width:56px" });
  const szIn = h("input", { type: "number", min: 0, step: 100, value: param(PY, "max_vessel_wmt", b.avgShip > 0 && isFinite(b.avgShip) ? String(Math.round(b.avgShip)) : ""), style: "width:96px" });
  const ore = (r) => (hold ? r.ore : r.lim + r.mar + r.sap), S = (f) => G.reduce((a, r) => a + f(r), 0);
  const draw = () => {
    const tOre = S(ore), tW = S((r) => r.waste), tS = S((r) => r.ship);
    const cell = (r, k) => h("td", { class: "r" }, numIn(r[k], (v) => { r[k] = v; dirty = true; sums(); }));
    const oreC = {}, srC = {}, stC = {}, foot = h("tr", {});
    const sums = () => { let st = SH.open; for (const r of G) { st += ore(r) - r.ship; if (oreC[r.p]) oreC[r.p].textContent = n0(ore(r)); srC[r.p].textContent = ore(r) ? n2(r.waste / ore(r)) : "–"; stC[r.p].textContent = n0(st); stC[r.p].className = "r" + (st < 0 ? " badtxt" : ""); }
      const o = S(ore), w = S((r) => r.waste); foot.replaceChildren(...["Total", `${G.filter((r) => r.op).length} mo.`, ...(hold ? [n0(o)] : [n0(S((r) => r.lim)), n0(S((r) => r.mar)), n0(S((r) => r.sap)), n0(o)]), n0(w), o ? n2(w / o) : "–", n0(S((r) => r.shipN)), n0(S((r) => r.ship)), n0(SH.open + o - S((r) => r.ship)), n0(b.T.ore)].map((x, i) => h("th", { class: i ? "r" : "" }, x))); };
    body.replaceChildren(
      kpiCards([{ label: `${PY} Ore Target`, value: n0(tOre), unit: "WMT", sub: b.T.ore ? `${tOre >= b.T.ore ? "+" : "−"}${Math.abs(Math.round(((tOre - b.T.ore) / b.T.ore) * 100))}% vs ${PY - 1} baseline` : "" }, { label: "Waste Target", value: n0(tW), unit: "WMT", sub: `stripping ratio ${tOre ? n2(tW / tOre) : "–"} : 1` },
        { label: "Shipment Target", value: n0(tS), unit: "WMT", sub: `${n0(S((r) => r.shipN))} shipment(s)` },
        ...(SH.total > 0 ? [{ label: "Shippable Ore", value: n0(SH.total), unit: "WMT", sub: `resource ${n0(SH.res)} + ${PY - 1} ending stock ${n0(SH.open)}${tOre > SH.res ? ` · mining target exceeds the resource by ${n0(tOre - SH.res)}` : tS > SH.total ? ` · shipments exceed it by ${n0(tS - SH.total)}` : ` · plan ships ${Math.round((tS / SH.total) * 100)}%`}`, tone: tOre > SH.res || tS > SH.total ? "bad" : "" }] : []),
        { label: "Operating Months", value: String(G.filter((r) => r.op).length), sub: G.filter((r) => r.op).map((r) => r.label).join(" ") || "none set" }]),
      h("div", { class: "tbl" }, h("table", { class: "rep-t plan-grid" },
        h("thead", {}, h("tr", {}, ["Month", "Operating", ...(hold ? ["Ore"] : ["Limonite", "Marginal", "Saprolite", "Total ore"]), "Waste", "Stripping ratio", "Shipments", "Shipped WMT", "Ending stock", `${PY - 1} ore`].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, G.map((r) => { const cb = h("input", { type: "checkbox", checked: r.op, disabled: ro(), "aria-label": `${r.label} operating` }); cb.onchange = () => { r.op = cb.checked; dirty = true; sums(); };
          return h("tr", {}, h("td", {}, h("b", {}, r.label)), h("td", { class: "r" }, cb), ...(hold ? [cell(r, "ore")] : [cell(r, "lim"), cell(r, "mar"), cell(r, "sap"), (oreC[r.p] = h("td", { class: "r" }))]), cell(r, "waste"), (srC[r.p] = h("td", { class: "r" })), cell(r, "shipN"), cell(r, "ship"), (stC[r.p] = h("td", { class: "r" })), h("td", { class: "r muted" }, n0(b.M[`${PY - 1}${r.p.slice(4)}`]?.ore))); })),
        h("tfoot", {}, foot))),
      h("p", { class: "muted small" }, `Ending stock = ${PY - 1} ending inventory (${n0(SH.open)} WMT) + ore mined − shipped, month by month; red means the month ships more than the yard holds.`),
      h("div", { class: "cgrid" }, panelT(`${PY} Plan vs ${PY - 1} Baseline`, "Ore WMT per month", "", bars(X, [{ name: `${PY - 1}`, color: "#9AA8B8", get: (m) => b.M[`${PY - 1}${m.p.slice(4)}`]?.ore || 0 }, { name: `${PY} plan`, color: C[0], get: (m) => ore(G.find((x) => x.p === m.p)) }], "WMT", n0), legend([["#9AA8B8", `${PY - 1} baseline`], [C[0], `${PY} plan`]])),
        panelT(`${PY} Mined vs Shipped`, "Plan WMT per month", "", bars(X, [{ name: "Mined", color: C[0], get: (m) => ore(G.find((x) => x.p === m.p)) }, { name: "Shipped", color: C[2], get: (m) => G.find((x) => x.p === m.p).ship }], "WMT", n0), legend([[C[0], "Ore mined"], [C[2], "Ore shipped"]]))));
    sums();
  };
  const sure = async (what) => !G.some((r) => ore(r) || r.waste || r.ship) ? true : confirmBox(`Replace the ${PY} monthly targets on screen with ${what}? Nothing is saved until you press Save Plan.`, "Replace");
  const prefill = async () => {
    if (!b.has) return toast(`No ${PY - 1} production to pre-fill from`, true);
    if (!(await sure(`the ${PY - 1} baseline adjusted by the change %`))) return;
    const g = 1 + num(gOre.value) / 100, gw = 1 + num(gW.value) / 100;
    for (const r of G) { const m = b.M[`${PY - 1}${r.p.slice(4)}`], split = m.lim + m.mar + m.sap;   // ore entered without a split follows the month's split, else saprolite
      const f = (x) => Math.round((split ? x + m.un * (x / split) : 0) * g); r.lim = f(m.lim); r.mar = f(m.mar); r.sap = split ? f(m.sap) : Math.round(m.un * g); r.ore = hold ? Math.round(m.ore * g) : r.lim + r.mar + r.sap; r.waste = Math.round(m.waste * gw); r.op = m.ore + m.waste > 0;
      r.ship = Math.round((m.ship || 0) * g); r.shipN = isFinite(b.avgShip) && b.avgShip > 0 ? Math.round(r.ship / b.avgShip) : 0; }
    dirty = true; draw(); toast("Pre-filled from the baseline. Review, then Save Plan.");
  };
  const maxPlan = async () => {
    if (!(SH.res > 0)) return toast("Add the remaining resource under Mine Blocks first", true);
    if (!(num(szIn.value) > 0)) return toast("Enter the vessel size in WMT first", true);
    if (!(await sure("the maximum-production plan"))) return;
    const vessel = Math.round(num(szIn.value)), P = maximize(PY, { res: SH.res, open: SH.open, vessel, v0: num(vIn.value) }), sr = isFinite(b.sr) ? b.sr : 0;
    hold = true; for (const r of G) { r.lim = r.mar = r.sap = 0; r.ore = P.ore[r.p] || 0; r.waste = Math.round(r.ore * sr); r.shipN = P.n[r.p] || 0; r.ship = r.shipN * vessel; r.op = r.ore > 0 || r.ship > 0; }
    dirty = true; draw(); toast(`Maximum plan: ${n0(SH.res)} WMT mined Mar–Oct, ${n0(S((r) => r.shipN))} vessels of ${n0(vessel)} WMT. Review, then Save Plan.`);
  };
  const save = async () => {
    const list = []; for (const r of G) list.push([r.p, K.lim, hold ? 0 : r.lim], [r.p, K.mar, hold ? 0 : r.mar], [r.p, K.sap, hold ? 0 : r.sap], [r.p, K.ore, ore(r)], [r.p, K.waste, r.waste], [r.p, K.ship, r.ship], [r.p, K.shipN, r.shipN], [r.p, K.op, r.op ? 1 : 0]);
    try { const n = await saveTargets(list); await setParam(PY, "ore_change_pct", gOre.value || 0); await setParam(PY, "waste_change_pct", gW.value || 0); await setParam(PY, "mix_hold", hold ? 1 : 0); await setParam(PY, "max_first_vessels", vIn.value || 0); if (num(szIn.value) > 0) await setParam(PY, "max_vessel_wmt", szIn.value); dirty = false; toast(n ? `Plan saved (${n} target(s) changed)` : "No changes to save"); redraw(); } catch (e) { toast(e.message, true); }
  };
  const holdCb = h("input", { type: "checkbox", checked: hold, id: "mixhold" }); holdCb.onchange = () => { if (holdCb.checked) for (const r of G) r.ore = r.lim + r.mar + r.sap || r.ore; hold = holdCb.checked; dirty = true; draw(); };
  root.append(card(`${PY} Operations Plan`,
    h("p", { class: "muted small" }, `Monthly targets in WMT, set by Mine Planning and Engineering. They become the plan lines and "% of plan" on the Executive Dashboard. With the ore mix on hold the plan carries total ore only; shipment grade follows the actual inventory and exposed benches.`),
    ro() ? h("span", { class: "chip" }, "View Only") : h("div", {}, h("div", { class: "bar" }, h("label", { class: "row" }, holdCb, " Hold ore mix (total ore only)"), btn("Save Plan", save, "primary")),
      h("div", { class: "bar" }, h("label", { class: "row" }, "Vessels in the first shipping month ", vIn), h("label", { class: "row" }, "Vessel size WMT ", szIn), btn("Maximize from Resource", maxPlan), h("span", { class: "muted small" }, "mine March–October, ship from April")),
      h("div", { class: "bar" }, h("label", { class: "row" }, "Ore change % ", gOre), h("label", { class: "row" }, "Waste change % ", gW), btn(`Pre-fill from ${PY - 1} Baseline`, prefill))), body));
  draw();
}

/* ---------- Mine Blocks: remaining resource, mining sequence and the map ---------- */
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** the Operations Plan ore, month by month, drawn from the blocks in sequence order → { byBlock: { id: { wmt, first, last, m: { p: wmt } } }, short } */
export function sequence(PY, blocks) {
  const T = targets(PY), left = Object.fromEntries(blocks.map((b) => [b.id, num(b.resource_wmt)])), by = Object.fromEntries(blocks.map((b) => [b.id, { wmt: 0, first: "", last: "", m: {} }]));
  let short = 0;
  for (const m of months(PY)) { let need = num(T[m.p]?.[K.ore]?.target);
    for (const b of blocks) { if (need <= 0) break; const take = Math.min(need, left[b.id]); if (take <= 0) continue; left[b.id] -= take; need -= take; const o = by[b.id]; o.wmt += take; o.m[m.p] = take; o.first ||= m.label; o.last = m.label; }
    short += need; }
  return { byBlock: by, short };
}
const TILE = (z, y, x) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
/** One map: South Pit blocks on satellite imagery (web-mercator tiles, zoom 17) with an inset of the whole MPSA (zoom 14). Tiles that cannot load are dropped, leaving the line map. */
function mapSvg(blocks, seq) {
  const G = GEO.rc, Z = 17, ZI = 14, T = 256, B = G.boundary;
  const mx = (lon, z) => ((lon + 180) / 360) * T * 2 ** z, my = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * T * 2 ** z;
  const tiles = (x0, y0, w, hh, z) => { const o = []; for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + w) / T); tx++) for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + hh) / T); ty++) o.push(`<image href="${TILE(z, ty, tx)}" crossorigin="anonymous" x="${(tx * T - x0).toFixed(1)}" y="${(ty * T - y0).toFixed(1)}" width="${T + 0.6}" height="${T + 0.6}"/>`); return o.join(""); };
  const ext = (pts, z) => { const xs = pts.map((p) => mx(p[0], z)), ys = pts.map((p) => my(p[1], z)); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  // inset frame (whole tenement), native zoom-14 pixels
  const ie = ext(B.ring, ZI), ip = 16, ix0 = ie[0] - ip, iy0 = ie[1] - ip - 20, iw = ie[2] - ie[0] + 2 * ip, ih = ie[3] - ie[1] + 2 * ip + 20;
  // main frame: the blocks, with room on the right for the inset
  const me = ext(G.blocks.flatMap((g) => g.ring), Z), pad = 46, x0 = me[0] - pad, y0 = me[1] - pad, W = me[2] - me[0] + 2 * pad + iw + 28, H = Math.max(me[3] - me[1] + 2 * pad, ih + 60);
  const X = (p) => (mx(p[0], Z) - x0).toFixed(1), Y = (p) => (my(p[1], Z) - y0).toFixed(1), path = (r, close, fx = X, fy = Y) => "M" + r.map((p) => fx(p) + " " + fy(p)).join("L") + (close ? "Z" : "");
  const halo = "paint-order:stroke;stroke:rgba(0,0,0,.8);stroke-width:3.5px;fill:#fff", mpp = (40075016.686 * Math.cos((G.blocks[0].ring[0][1] * Math.PI) / 180)) / (T * 2 ** Z), bar = 200 / mpp;
  const out = [`<svg viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" class="planmap" role="img" aria-label="${esc(G.name)} on satellite imagery, with an inset of ${esc(B.name)}">`, `<rect width="100%" height="100%" fill="#2b3440"/>`, tiles(x0, y0, W, H, Z)];
  out.push(`<path d="${path(B.ring, true)}" fill="none" stroke="#FFD23F" stroke-width="3"><title>${esc(B.name)}: ${n0(B.ha)} ha</title></path>`);
  for (const l of G.lines) out.push(`<path d="${path(l)}" fill="none" stroke="#fff" stroke-width="1" opacity=".55"/>`);
  for (const g of G.blocks) { const b = blocks.find((x) => x.name === g.name), s = b && seq.byBlock[b.id], res = num(b?.resource_wmt), f = res ? Math.min(1, (s?.wmt || 0) / res) : 0, cx = (g.ring[0][0] + g.ring[1][0]) / 2, cy = (g.ring[0][1] + g.ring[2][1]) / 2, ty = +Y([0, cy]);
    out.push(`<path d="${path(g.ring, true)}" fill="#4DA3FF" fill-opacity="${(0.08 + 0.37 * f).toFixed(2)}" stroke="#fff" stroke-width="2"><title>${esc(g.name)}: ${n0(res)} WMT remaining, ${n0(s?.wmt || 0)} WMT planned</title></path>`,
      `<text x="${X([cx])}" y="${(ty - 14).toFixed(1)}" text-anchor="middle" font-size="17" font-weight="700" style="${halo}">${esc(g.name)}${b?.seq ? " · #" + b.seq : ""}</text>`,
      `<text x="${X([cx])}" y="${(ty + 5).toFixed(1)}" text-anchor="middle" font-size="13" style="${halo}">${g.ha} ha · ${n0(res)} WMT</text>`,
      `<text x="${X([cx])}" y="${(ty + 23).toFixed(1)}" text-anchor="middle" font-size="13" style="${halo}">${s?.wmt ? `planned ${n0(s.wmt)} (${Math.round(f * 100)}%)` : "not in plan"}</text>`); }
  out.push(`<path d="M16 ${(H - 18).toFixed(0)}h${bar.toFixed(1)}" stroke="#fff" stroke-width="4"/><text x="${(bar + 24).toFixed(0)}" y="${(H - 13).toFixed(0)}" font-size="13" style="${halo}">200 m</text>`,
    `<text x="16" y="34" font-size="15" font-weight="700" style="${halo}">N ↑</text>`, `<text x="${(W - 10).toFixed(0)}" y="${(H - 8).toFixed(0)}" text-anchor="end" font-size="10" style="${halo}">Imagery © Esri and its data providers</text>`);
  // inset: whole tenement, with the main frame marked
  const k = 2 ** (ZI - Z), IX = (p) => (mx(p[0], ZI) - ix0).toFixed(1), IY = (p) => (my(p[1], ZI) - iy0).toFixed(1), ox = W - iw - 14, oy = 14;
  out.push(`<svg x="${ox.toFixed(0)}" y="${oy}" width="${iw.toFixed(0)}" height="${ih.toFixed(0)}" viewBox="0 0 ${iw.toFixed(0)} ${ih.toFixed(0)}" class="planmap-inset"><rect width="100%" height="100%" fill="#2b3440"/>`, tiles(ix0, iy0, iw, ih, ZI),
    `<path d="${path(B.ring, true, IX, IY)}" fill="#FFD23F" fill-opacity=".08" stroke="#FFD23F" stroke-width="2"/>`,
    ...G.blocks.map((g) => `<path d="${path(g.ring, true, IX, IY)}" fill="#4DA3FF" fill-opacity=".35" stroke="#fff" stroke-width=".8"/>`),
    `<rect x="${(x0 * k - ix0).toFixed(1)}" y="${(y0 * k - iy0).toFixed(1)}" width="${(W * k).toFixed(1)}" height="${(H * k).toFixed(1)}" fill="none" stroke="#FF4D4D" stroke-width="2"/>`,
    `<text x="${(iw / 2).toFixed(0)}" y="17" text-anchor="middle" font-size="11.5" font-weight="700" style="${halo}">${esc(B.name)}</text><text x="${(iw / 2).toFixed(0)}" y="31" text-anchor="middle" font-size="10.5" style="${halo}">${n0(B.ha)} ha · red = this map</text>`,
    `<rect x=".75" y=".75" width="${(iw - 1.5).toFixed(1)}" height="${(ih - 1.5).toFixed(1)}" fill="none" stroke="#fff" stroke-width="1.5"/></svg></svg>`);
  const d = h("div", { class: "planmap-box" }); d.innerHTML = out.join(""); d.querySelectorAll("image").forEach((i) => i.addEventListener("error", () => i.remove())); return d;
}
function blocksTab(root, PY, redraw) {
  const blocks = DB.live("mine_block").filter((b) => b.active !== false).sort((a, b) => (num(a.seq) || 99) - (num(b.seq) || 99) || String(a.name).localeCompare(String(b.name)));
  if (!blocks.length) return root.append(card("Mine Blocks", h("p", { class: "muted" }, "No mine blocks yet. Add them under Master Data → ENV / MPE → Mine Blocks (name, area, remaining resource, mining sequence).")));
  const S = sequence(PY, blocks), X = months(PY), res = blocks.reduce((a, b) => a + num(b.resource_wmt), 0), plan = blocks.reduce((a, b) => a + S.byBlock[b.id].wmt, 0) + S.short, SH = shippable(PY);
  const asOf = blocks.map((b) => b.resource_as_of).filter(Boolean).sort().pop(), seqIn = {};
  const saveSeq = async () => { try { const ops = blocks.filter((b) => num(seqIn[b.id].value) !== num(b.seq)).map((b) => [{ seq: num(seqIn[b.id].value) }, b]); if (!ops.length) return toast("No changes to save"); await DB.saveMany("mine_block", ops); toast("Mining sequence saved"); redraw(); } catch (e) { toast(e.message, true); } };
  const used = X.filter((m) => blocks.some((b) => S.byBlock[b.id].m[m.p]));
  root.append(
    h("p", { class: "muted small" }, `Remaining resource by block from Mine Planning and Engineering${asOf ? `, as of ${asOf}` : ""}. No pit design yet, so the ${PY} ore targets are drawn from the blocks in mining-sequence order until each block's resource is used up. Change the sequence to test another order.`),
    kpiCards([{ label: "Shippable Ore", value: n0(SH.total), unit: "WMT", sub: `resource + ${PY - 1} ending stock ${n0(SH.open)}` }, { label: "Remaining Resource", value: n0(res), unit: "WMT", sub: `${blocks.length} block(s), in situ` }, { label: `${PY} Ore Target`, value: n0(plan), unit: "WMT", sub: plan ? `${Math.round((plan / res) * 100)}% of the resource` : "save the Operations Plan first" },
      { label: `Remaining After ${PY}`, value: n0(Math.max(0, res - plan)), unit: "WMT", sub: S.short > 0 ? `plan exceeds the resource by ${n0(S.short)} WMT` : "", tone: S.short > 0 ? "bad" : "" }, { label: "Mine Life at Plan Rate", value: plan ? (res / plan).toFixed(1) : "–", unit: plan ? "years" : "", sub: "remaining resource ÷ yearly ore target" }]),
    S.short > 0 ? h("div", { class: "xgaps", role: "status" }, h("b", {}, "Plan exceeds resource "), `The ${PY} ore target is ${n0(S.short)} WMT more than the blocks hold. Lower the target or add resource (new blocks, updated estimates).`) : "",
    card("Map", mapSvg(blocks, S),
      h("p", { class: "muted small" }, `Yellow line: ${GEO.rc.boundary.name} boundary (${n0(GEO.rc.boundary.ha)} ha, from the KMZ); the inset shows the whole tenement. Satellite imagery loads when online and is kept for offline use once viewed; its date is not the survey date. Block outlines are approximate: edges from the clipped active-area linework, heights from the stated block areas. Stronger blue = more of the block mined in the plan. North Pit has no outline in the files. Casiguran is left out until its confirmation drilling is done.`)),
    card(`Blocks and ${PY} Sequence`, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
      h("thead", {}, h("tr", {}, ["Sequence", "Block", "Pit", "Area (ha)", "Resource (WMT)", `Planned ${PY} (WMT)`, "Months", "Remaining after", "Depleted"].map((x, i) => h("th", { class: i > 2 ? "r" : "" }, x)))),
      h("tbody", {}, blocks.map((b) => { const o = S.byBlock[b.id], r = num(b.resource_wmt); seqIn[b.id] = h("input", { type: "number", min: 1, value: b.seq || "", style: "width:64px", disabled: ro(), "aria-label": `${b.name} sequence` });
        return h("tr", {}, h("td", {}, seqIn[b.id]), h("td", {}, h("b", {}, b.name), b.remarks ? h("div", { class: "muted small" }, b.remarks) : ""), h("td", {}, b.pit || "–"), ...[b.area_ha ?? "–", n0(r), n0(o.wmt), o.first ? (o.first === o.last ? o.first : `${o.first}–${o.last}`) : "–", n0(r - o.wmt), r ? Math.round((o.wmt / r) * 100) + "%" : "–"].map((x) => h("td", { class: "r" }, String(x)))); })),
      h("tfoot", {}, h("tr", {}, ["", "Total", "", n2(blocks.reduce((a, b) => a + num(b.area_ha), 0)), n0(res), n0(plan - S.short), "", n0(res - plan + S.short), res ? Math.round(((plan - S.short) / res) * 100) + "%" : ""].map((x, i) => h("th", { class: i > 2 ? "r" : "" }, x)))))),
      ro() ? "" : h("div", { class: "bar" }, btn("Save Sequence", saveSeq, "primary"), h("span", { class: "muted small" }, "Resource figures are edited under Master Data → ENV / MPE → Mine Blocks."))),
    used.length ? card(`${PY} Mining Schedule by Block`, h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Block", ...used.map((m) => m.label), "Total"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, blocks.filter((b) => S.byBlock[b.id].wmt).map((b) => h("tr", {}, [b.name, ...used.map((m) => (S.byBlock[b.id].m[m.p] ? n0(S.byBlock[b.id].m[m.p]) : "")), n0(S.byBlock[b.id].wmt)].map((x, i) => h("td", { class: i ? "r" : "" }, x))))))),
      h("p", { class: "muted small" }, "Ore WMT per month. Waste is not allocated to blocks until there is a pit design.")) : "");
}

/* ---------- Equipment Plan: complement, cycle-time hours for material movement, development and environmental work ---------- */
export const EQ_DEF = () => ({ eff: 83, spot: 0.7, dens: 1.5, reserve: 10,
  delays: [{ name: "Shift change and travel to the work area", min: 15 }, { name: "Pre-start inspection and toolbox meeting", min: 15 }, { name: "Meal break", min: 60 }, { name: "Refuelling and greasing", min: 15 }],
  rain: { 1: 8, 2: 6, 3: 5, 4: 4, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3, 10: 4, 11: 6, 12: 8 },
  classes: [
    { id: "ex36", name: "Excavator 36 t (SY365H)", type: "excavator", rx: "365", shifts: 2, sched: 20, ma: 85, ua: 90, m3: 1.9, fill: 95, cyc: 28 },
    { id: "ex20", name: "Excavator 20–25 t (320, 323, E200, SY245H)", type: "excavator", rx: "!365", shifts: 2, sched: 20, ma: 85, ua: 90, m3: 1.0, fill: 95, cyc: 24 },
    { id: "dt", name: "Dump truck (HOWO)", type: "dump_truck", shifts: 2, sched: 20, ma: 85, ua: 90 },
    { id: "dz", name: "Dozer", type: "dozer", shifts: 1, sched: 12, ma: 85, ua: 85 }, { id: "gr", name: "Grader", type: "grader", shifts: 1, sched: 12, ma: 85, ua: 85 },
    { id: "rc", name: "Road compactor", type: "road_compactor", shifts: 1, sched: 12, ma: 85, ua: 85 }, { id: "ld", name: "Wheel loader", type: "loader", shifts: 1, sched: 12, ma: 85, ua: 85, m3: 3, fill: 90, cyc: 45 },
    { id: "wt", name: "Water truck", type: "water_truck", shifts: 2, sched: 22, ma: 85, ua: 90 }],
  mm: [
    { name: "Ore: Pit → Mine Yard", basis: "ore", share: 15, km: 1.5, vl: 20, ve: 25, tf: 18, q: 1, dump: 1.5, wait: 2, avail: 100, loader: "ex20", recv: "ex20", recvRate: 250 },
    { name: "Ore: Pit → Pier Stockyard", basis: "ore", share: 35, km: 4, vl: 20, ve: 25, tf: 18, q: 1, dump: 1.5, wait: 2, avail: 100, loader: "ex20", recv: "ex20", recvRate: 250 },
    { name: "Ore: Pit → LCT (direct barging)", basis: "ore", share: 50, km: 4.5, vl: 20, ve: 25, tf: 18, q: 2, dump: 2, wait: 4, avail: 75, loader: "ex20", recv: "", recvRate: 0 },
    { name: "Compositing: Mine Yard → Pier Stockyard", basis: "ore", share: 15, km: 3, vl: 20, ve: 25, tf: 18, q: 1, dump: 1.5, wait: 2, avail: 100, loader: "ex20", recv: "ex20", recvRate: 250 },
    { name: "Barging: Pier Stockyard → LCT", basis: "ship", share: 52, km: 0.5, vl: 15, ve: 20, tf: 22, q: 2, dump: 2, wait: 4, avail: 75, loader: "ex20", recv: "", recvRate: 0 },
    { name: "Waste: Pit → Waste Dump", basis: "waste", share: 100, km: 1, vl: 20, ve: 25, tf: 18, q: 1, dump: 1.5, wait: 2, avail: 100, loader: "ex20", recv: "dz", recvRate: 300 }],
  da: [
    { group: "Development", name: "Clearing and grubbing", cls: "dz", method: "qty", qty: 0, unit: "ha", rate: 0.15, units: 0, hpd: 0, from: 3, to: 6 },
    { group: "Development", name: "Haul road construction: cut and fill", cls: "ex20", method: "qty", qty: 0, unit: "m", rate: 8, units: 0, hpd: 0, from: 3, to: 5 },
    { group: "Development", name: "Haul road construction: grading", cls: "gr", method: "qty", qty: 0, unit: "m", rate: 40, units: 0, hpd: 0, from: 3, to: 5 },
    { group: "Development", name: "Haul road construction: compaction", cls: "rc", method: "qty", qty: 0, unit: "m", rate: 40, units: 0, hpd: 0, from: 3, to: 5 },
    { group: "Development", name: "Haul road maintenance: grading", cls: "gr", method: "alloc", qty: 0, unit: "", rate: 0, units: 2, hpd: 8, from: 3, to: 10 },
    { group: "Development", name: "Haul road maintenance: compaction", cls: "rc", method: "alloc", qty: 0, unit: "", rate: 0, units: 1, hpd: 6, from: 3, to: 10 },
    { group: "Development", name: "Stockyard preparation and maintenance", cls: "dz", method: "alloc", qty: 0, unit: "", rate: 0, units: 1, hpd: 6, from: 3, to: 10 },
    { group: "Development", name: "Drainage and silt pond construction", cls: "ex20", method: "qty", qty: 0, unit: "m³", rate: 60, units: 0, hpd: 0, from: 3, to: 5 },
    { group: "Environmental", name: "Silt pond desilting", cls: "ex20", method: "qty", qty: 0, unit: "m³", rate: 50, units: 0, hpd: 0, from: 3, to: 10 },
    { group: "Environmental", name: "Dust suppression (road watering)", cls: "wt", method: "alloc", qty: 0, unit: "", rate: 0, units: 2, hpd: 10, from: 3, to: 10 },
    { group: "Environmental", name: "Drainage and canal maintenance", cls: "ex20", method: "alloc", qty: 0, unit: "", rate: 0, units: 1, hpd: 4, from: 3, to: 10 },
    { group: "Environmental", name: "Rehabilitation: backfilling and reshaping", cls: "dz", method: "qty", qty: 0, unit: "ha", rate: 0.05, units: 0, hpd: 0, from: 8, to: 10 },
    { group: "Environmental", name: "Rehabilitation: topsoil spreading", cls: "ex20", method: "qty", qty: 0, unit: "ha", rate: 0.04, units: 0, hpd: 0, from: 8, to: 10 }] });
/** fills in settings that an older saved plan does not have */
const eqNorm = (P) => { const D = EQ_DEF(); for (const k of ["eff", "spot", "dens", "reserve", "delays", "rain"]) if (P[k] === undefined) P[k] = D[k];
  for (const c of P.classes) { if (c.shifts === undefined) c.shifts = num(c.sched) > 12 ? 2 : 1; if (c.bucket && !c.m3) { c.fill = 95; c.m3 = +(num(c.bucket) / (0.95 * num(P.dens))).toFixed(2); } delete c.bucket; }
  for (const a of P.mm) { if (a.q === undefined) a.q = 0; if (a.avail === undefined) a.avail = 100; } return P; };
const eqLoad = (PY) => { try { const j = JSON.parse(param(PY, "equip_plan", "")); if (j && j.classes && j.mm && j.da) return eqNorm(j); } catch { /* not set yet */ } return EQ_DEF(); };
const inReg = (c) => DB.live("equipment_unit").filter((u) => u.active !== false && u.equip_type === c.type && (!c.rx || (c.rx[0] === "!" ? !String(u.model || "").includes(c.rx.slice(1)) : String(u.model || "").includes(c.rx)))).length;
/** Productivity and complement model. P = plan settings; X = [{ p, days, ore, waste, ship }] monthly targets.
 *  Working time per unit and day: scheduled hours − fixed delays per shift × shifts = net hours; × availability × use of availability = effective hours. Working days = days − weather days lost.
 *  Bucket load (WMT per pass) = bucket m³ × fill factor × loose density. Passes = WMT per trip ÷ bucket load, rounded up. Loading time = passes × bucket cycle.
 *  Truck cycle (min) = queue at loading + spotting + loading + loaded haul + dumping + empty return + wait at the destination.
 *  Truck productivity (WMT per truck-hour) = WMT per trip × 60 ÷ cycle × job efficiency. Loading productivity = WMT per trip × 60 ÷ (loading + spotting) × job efficiency.
 *  Hours are divided by the destination availability (an LCT is not always on the ramp), because the fleet stays committed while it waits.
 *  Units required in a month = hours ÷ (working days × effective hours per day); the complement is the peak month plus the standby reserve, rounded up. */
export function equipCalc(P, X) {
  const eff = (num(P.eff) || 100) / 100, cls = Object.fromEntries(P.classes.map((c) => [c.id, c])), H = {}, acts = [], spot = num(P.spot), fixed = (P.delays || []).reduce((a, d) => a + num(d.min), 0) / 60, lost = (m) => Math.min(m.days, num(P.rain?.[+m.p.slice(5)]));
  const passW = (c) => (c ? (num(c.m3) > 0 ? num(c.m3) * (num(c.fill) / 100) * (num(P.dens) || 1) : num(c.bucket)) : 0);
  const time = (c) => { const net = Math.max(0, num(c.sched) - fixed * (num(c.shifts) || 0)), av = net * (num(c.ma) / 100); return { sched: num(c.sched), fixed: fixed * (num(c.shifts) || 0), net, av, eff: av * (num(c.ua) / 100) }; };
  const add = (cid, cat, p, hrs) => { if (!cls[cid] || !(hrs > 0)) return; const o = (H[cid] ||= { mm: 0, dev: 0, env: 0, m: {} }); o[cat] += hrs; o.m[p] = (o.m[p] || 0) + hrs; };
  for (const a of P.mm) { const L = cls[a.loader], tf = num(a.tf), pw = passW(L), passes = pw > 0 && tf > 0 ? Math.ceil(tf / pw - 1e-9) : 0, load = passes * (num(L?.cyc) / 60), av = Math.min(1, (num(a.avail) || 100) / 100);
    const haul = num(a.vl) > 0 ? (num(a.km) / num(a.vl)) * 60 : 0, back = num(a.ve) > 0 ? (num(a.km) / num(a.ve)) * 60 : 0, cycle = num(a.q) + spot + load + haul + num(a.dump) + back + num(a.wait);
    const r = { a, pw, passes, load, haul, back, cycle, wmt: 0, trips: 0, truckH: 0, loadH: 0, recvH: 0, match: load + spot > 0 ? cycle / (load + spot) : NaN, tph: cycle > 0 ? (tf * 60 * eff * av) / cycle : 0, lph: load + spot > 0 ? (tf * 60 * eff * av) / (load + spot) : 0, dig: num(L?.cyc) > 0 ? (pw * 3600 * eff) / num(L.cyc) : 0, peakT: 0, peakL: 0 };
    for (const m of X) { const t = (num(m[a.basis]) * num(a.share)) / 100; if (!(t > 0) || !(tf > 0)) continue; const trips = t / tf, th = (trips * cycle) / 60 / eff / av, lh = (trips * (load + spot)) / 60 / eff / av, rh = num(a.recvRate) > 0 ? t / num(a.recvRate) : 0, wd = m.days - lost(m);
      r.wmt += t; r.trips += trips; r.truckH += th; r.loadH += lh; r.recvH += rh; add("dt", "mm", m.p, th); add(a.loader, "mm", m.p, lh); if (a.recv) add(a.recv, "mm", m.p, rh);
      if (cls.dt && wd > 0) r.peakT = Math.max(r.peakT, th / (wd * time(cls.dt).eff || Infinity)); if (L && wd > 0) r.peakL = Math.max(r.peakL, lh / (wd * time(L).eff || Infinity)); }
    acts.push(r); }
  const dev = P.da.map((a) => { const ms = X.filter((m) => +m.p.slice(5) >= num(a.from) && +m.p.slice(5) <= num(a.to)), days = ms.reduce((s, m) => s + m.days, 0);
    const hrs = a.method === "qty" ? (num(a.rate) > 0 ? num(a.qty) / num(a.rate) : 0) : num(a.units) * num(a.hpd) * days; for (const m of ms) add(a.cls, a.group === "Environmental" ? "env" : "dev", m.p, days ? (hrs * m.days) / days : 0); return { a, hrs }; });
  const need = P.classes.map((c) => { const o = H[c.id] || { mm: 0, dev: 0, env: 0, m: {} }, t = time(c), cap = (m) => (m.days - lost(m)) * t.eff, u = Object.fromEntries(X.map((m) => [m.p, cap(m) > 0 ? (o.m[m.p] || 0) / cap(m) : 0]));
    const peak = X.reduce((b, m) => (u[m.p] > (b ? u[b.p] : 0) ? m : b), null), base = peak ? u[peak.p] : 0; return { c, ...o, total: o.mm + o.dev + o.env, u, peak, t, base, units: Math.ceil(base * (1 + num(P.reserve) / 100) - 1e-9) }; });
  return { acts, dev, need, fixed, lost };
}
function equipTab(root, PY, redraw) {
  const T = targets(PY), X = months(PY).map((m) => ({ ...m, ore: num(T[m.p]?.[K.ore]?.target), waste: num(T[m.p]?.[K.waste]?.target), ship: num(T[m.p]?.[K.ship]?.target) })), OPX = X.filter((m) => m.ore + m.waste + m.ship > 0);
  if (!OPX.length) return root.append(card(`${PY} Equipment Plan`, h("p", { class: "muted" }, "Save the Operations Plan first. Equipment hours are calculated from its monthly ore, waste and shipment targets.")));
  const P = eqLoad(PY), saved = param(PY, "equip_plan", "") !== "", out = h("div", {}), box = h("div", {}), b = baseline(PY - 1);
  const inp = (o, k, w = 64) => numIn(o[k], (v) => { o[k] = v; calc(); }, w), txt = (o, k, w = 230) => { const e = h("input", { type: "text", value: o[k] || "", style: `width:${w}px`, disabled: ro() }); e.oninput = () => { o[k] = e.value; }; e.onchange = calc; return e; };
  const sel = (o, k, opts, re) => { const e = h("select", { disabled: ro() }, opts.map(([v, l]) => h("option", { value: v, selected: String(o[k]) === String(v) }, l))); e.onchange = () => { o[k] = e.value; re ? draw() : calc(); }; return e; };
  const clsOpts = (blank) => [...(blank ? [["", "none"]] : []), ...P.classes.map((c) => [c.id, c.name])], loaders = () => P.classes.filter((c) => num(c.m3) > 0).map((c) => [c.id, c.name]), n1 = (x) => (isFinite(x) ? x.toFixed(1) : "–"), short = (c) => c.name.replace(/ \(.*/, "");
  const th = (a) => h("thead", {}, h("tr", {}, a.map((x, i) => h("th", { class: i ? "r" : "" }, x)))), td = (x, i) => h("td", { class: i ? "r" : "" }, x), tbl = (cls, ...k) => h("div", { class: "tbl" }, h("table", { class: "rep-t small " + cls }, ...k));
  const calc = () => {
    const R = equipCalc(P, X), cn = Object.fromEntries(P.classes.map((c) => [c.id, c.name])), sh = R.need.filter((n) => n.units > inReg(n.c)), tot = (k) => R.need.reduce((a, n) => a + n[k], 0), dt = R.need.find((n) => n.c.id === "dt"), ex = R.need.filter((n) => n.c.type === "excavator");
    const moved = X.reduce((a, m) => a + m.ore + m.waste, 0), types = [...new Set(R.need.filter((n) => n.total > 0).map((n) => n.c.type))];
    out.replaceChildren(
      kpiCards([{ label: "Equipment Hours", value: n0(tot("total")), unit: "h", sub: `material movement ${n0(tot("mm"))} · development ${n0(tot("dev"))} · environmental ${n0(tot("env"))}` },
        { label: "Dump Trucks Required", value: String(dt?.units ?? 0), sub: `peak ${dt?.peak?.label || "–"}: ${n1(dt?.base)} working + ${num(P.reserve)}% reserve · ${n0(R.acts.reduce((a, r) => a + r.trips, 0))} trips` },
        { label: "Excavators Required", value: String(ex.reduce((a, n) => a + n.units, 0)), sub: ex.map((n) => `${n.units} × ${short(n.c)}`).join(" · ") },
        { label: "Classes Short", value: String(sh.length), sub: sh.length ? sh.map((n) => `${short(n.c)} −${n.units - inReg(n.c)}`).join(" · ") : "register covers the peak month", tone: sh.length ? "bad" : "" }]),
      card("Equipment Complement", tbl("", th(["Class", "Material movement h", "Development h", "Environmental h", "Total h", "Peak month", "Working units at peak", "Units required", "In register", "Surplus / short"]),
        h("tbody", {}, R.need.map((n) => { const reg = inReg(n.c), gap = reg - n.units; return h("tr", {}, [n.c.name, n0(n.mm), n0(n.dev), n0(n.env), n0(n.total), n.peak ? n.peak.label : "–", n1(n.base), String(n.units), String(reg), h("span", { class: gap < 0 ? "badtxt" : "" }, (gap > 0 ? "+" : "") + gap)].map(td)); }))),
        h("p", { class: "muted small" }, `Working units = peak-month hours ÷ (working days × effective hours per unit per day). Units required = working units + ${num(P.reserve)}% standby reserve, rounded up. The complement covers the whole site; a shortage against the register is what contractors or rentals must supply.`)),
      card("Working Time per Unit", tbl("", th(["Class", "Scheduled h/day", "Fixed delays h", "Net h/day", "After availability", "Effective h/day", "Share of 24 h", `Effective h, ${dt?.peak?.label || OPX[0].label}`]),
        h("tbody", {}, R.need.map((n) => { const pm = dt?.peak || OPX[0]; return h("tr", {}, [n.c.name, n1(n.t.sched), n1(n.t.fixed), n1(n.t.net), n1(n.t.av), n1(n.t.eff), `${Math.round((n.t.eff / 24) * 100)}%`, n0((pm.days - R.lost(pm)) * n.t.eff)].map(td)); }))),
        h("p", { class: "muted small" }, `Fixed delays: ${n0(R.fixed * 60)} min per shift × shifts per day. Effective hours = net hours × availability × use of availability. Weather days lost: ${OPX.map((m) => `${m.label} ${R.lost(m)}`).join(", ")}.`)),
      card("Productivity by Activity", tbl("", th(["Activity", "WMT", "Bucket load WMT", "Passes", "Load min", "Haul min", "Return min", "Cycle min", "Digging rate WMT/h", "Loading rate WMT/h", "WMT per truck-h", "Trucks per loading unit", "Trucks at peak", "Loading units at peak"]),
        h("tbody", {}, R.acts.map((r) => h("tr", {}, [r.a.name, n0(r.wmt), n2(r.pw), String(r.passes), n1(r.load), n1(r.haul), n1(r.back), n1(r.cycle), n0(r.dig), n0(r.lph), n1(r.tph), n1(r.match), n1(r.peakT), n1(r.peakL)].map(td))))),
        h("p", { class: "muted small" }, "Cycle = queue at loading + spotting + loading + loaded haul + dumping + empty return + wait at the destination. Digging rate is the loading unit working without waiting for trucks; loading rate includes truck spotting. Rates and WMT per truck-hour already include the job efficiency and the destination availability. Trucks and loading units at peak are working units before the reserve.")),
      card("Hours by Activity", tbl("", th(["Activity", "Trips", "Truck h", "Loading h", "Receiving h"]),
        h("tbody", {}, R.acts.map((r) => h("tr", {}, [r.a.name, n0(r.trips), n0(r.truckH), n0(r.loadH), n0(r.recvH)].map(td)))),
        h("tfoot", {}, h("tr", {}, ["Total", n0(R.acts.reduce((a, r) => a + r.trips, 0)), n0(R.acts.reduce((a, r) => a + r.truckH, 0)), n0(R.acts.reduce((a, r) => a + r.loadH, 0)), n0(R.acts.reduce((a, r) => a + r.recvH, 0))].map((x, i) => h("th", { class: i ? "r" : "" }, x))))),
        tbl("", h("thead", {}, h("tr", {}, ["Group", "Activity", "Equipment", "Hours"].map((x, i) => h("th", { class: i === 3 ? "r" : "" }, x)))), h("tbody", {}, R.dev.map((d) => h("tr", {}, [d.a.group, d.a.name, cn[d.a.cls] || "–", n0(d.hrs)].map((x, i) => td(x, i === 3 ? 1 : 0))))))),
      card("Units Required by Month", tbl("", th(["Class", ...OPX.map((m) => m.label)]), h("tbody", {}, R.need.filter((n) => n.total > 0).map((n) => h("tr", {}, [n.c.name, ...OPX.map((m) => n1(n.u[m.p]))].map(td))))), h("p", { class: "muted small" }, "Working units per month, before the standby reserve.")),
      card(`Check Against ${PY - 1} Actuals`, b.eq.length && b.T.own > 0 && moved > 0 ? tbl("", th(["Type", `${PY - 1} EUR operating h per 1,000 in-house WMT`, `${PY} plan h per 1,000 WMT moved`]),
        h("tbody", {}, types.map((ty) => { const o = b.eq.find((e) => e.ty === ty), pl = R.need.filter((n) => n.c.type === ty).reduce((a, n) => a + n.total, 0); return h("tr", {}, [ty.replace(/_/g, " "), o ? n2((o.opc / b.T.own) * 1000) : "–", n2((pl / moved) * 1000)].map(td)); }))) : h("p", { class: "muted" }, `No ${PY - 1} EUR hours and in-house tonnage to compare with.`),
        h("p", { class: "muted small" }, `Indicative only: ${PY - 1} EUR data is incomplete and has no dump trucks. A plan figure far below the actual means the cycle-time inputs or delays are too optimistic.`)));
  };
  const draw = () => {
    const delBtn = (list, i) => (ro() ? "" : Object.assign(btn("×", () => { list.splice(i, 1); draw(); }), { title: "Remove row", ariaLabel: "Remove row" }));
    box.replaceChildren(
      card("Critical Assumptions and Delays", h("div", { class: "bar" }, h("label", { class: "row" }, "Job efficiency % ", inp(P, "eff")), h("label", { class: "row" }, "Truck spotting min ", inp(P, "spot")), h("label", { class: "row" }, "Loose density WMT/m³ ", inp(P, "dens")), h("label", { class: "row" }, "Standby reserve % ", inp(P, "reserve"))),
        h("p", { class: "muted small" }, "Job efficiency 83% = 50 working minutes per hour (operator, manoeuvring, short stops). Loose density converts bucket volume to WMT. The standby reserve is added to the working units to cover breakdowns beyond the availability figure."),
        h("div", { class: "cgrid" }, h("div", {}, h("h3", {}, "Fixed Delays per Shift"), tbl("plan-grid", th(["Delay", "Minutes per shift", ""]), h("tbody", {}, P.delays.map((d, i) => h("tr", {}, [txt(d, "name", 280), inp(d, "min"), delBtn(P.delays, i)].map(td))))), ro() ? "" : btn("Add Delay", () => { P.delays.push({ name: "New delay", min: 0 }); draw(); })),
          h("div", {}, h("h3", {}, "Weather: Working Days Lost"), tbl("plan-grid", th(["Month", "Days in month", "Days lost (rain, wet roads)"]), h("tbody", {}, OPX.map((m) => h("tr", {}, [m.label, String(m.days), numIn(P.rain[+m.p.slice(5)], (v) => { P.rain[+m.p.slice(5)] = v; calc(); }, 64)].map(td)))))))),
      card("Equipment Classes", tbl("plan-grid", th(["Class", "In register", "Shifts/day", "Scheduled h/day", "Availability %", "Use of availability %", "Bucket m³", "Fill factor %", "Bucket cycle s"]),
          h("tbody", {}, P.classes.map((c) => h("tr", {}, [c.name, String(inReg(c)), inp(c, "shifts", 50), inp(c, "sched"), inp(c, "ma"), inp(c, "ua"), "m3" in c ? inp(c, "m3") : "", "m3" in c ? inp(c, "fill") : "", "m3" in c ? inp(c, "cyc") : ""].map(td))))),
        h("p", { class: "muted small" }, "Availability = share of net hours the unit is mechanically fit. Use of availability = share of available hours actually worked (the rest is standby, waiting for work, moving between faces, no operator).")),
      card("Material Movement: Cycle Time Inputs", tbl("plan-grid", th(["Activity", "Basis", "Share %", "One-way km", "Loaded km/h", "Empty km/h", "WMT per trip", "Queue at loading min", "Dump min", "Wait at destination min", "Destination availability %", "Loading unit", "Receiving unit", "Receiving WMT/h", ""]),
          h("tbody", {}, P.mm.map((a, i) => h("tr", {}, [txt(a, "name", 190), sel(a, "basis", [["ore", "Ore mined"], ["waste", "Waste"], ["ship", "Ore shipped"]]), inp(a, "share", 60), inp(a, "km", 50), inp(a, "vl", 50), inp(a, "ve", 50), inp(a, "tf", 50), inp(a, "q", 50), inp(a, "dump", 50), inp(a, "wait", 50), inp(a, "avail", 60), sel(a, "loader", loaders()), sel(a, "recv", clsOpts(true)), inp(a, "recvRate", 60), delBtn(P.mm, i)].map(td))))),
        ro() ? "" : btn("Add Activity", () => { P.mm.push({ name: "New activity", basis: "ore", share: 0, km: 1, vl: 20, ve: 25, tf: 18, q: 1, dump: 1.5, wait: 2, avail: 100, loader: loaders()[0]?.[0] || "", recv: "", recvRate: 0 }); draw(); }),
        h("p", { class: "muted small" }, "Share is the part of the month's ore mined, waste or ore shipped that takes this route. Destination availability is the share of working time the destination can receive trucks: for LCT routes, the time an LCT is on the ramp (tide, LCT changeover, vessel delays). Dump trucks do the hauling on every route.")),
      card("Development and Environmental Activities", tbl("plan-grid", th(["Group", "Activity", "Equipment", "Basis", "Quantity", "Unit", "Rate per h", "Units", "h/day", "From", "To", ""]),
          h("tbody", {}, P.da.map((a, i) => { const q = a.method === "qty", mo = MON.map((l, k) => [k + 1, l]); return h("tr", {}, [sel(a, "group", [["Development", "Development"], ["Environmental", "Environmental"]]), txt(a, "name", 250), sel(a, "cls", clsOpts(false)), sel(a, "method", [["qty", "Quantity"], ["alloc", "Allocation"]], true),
            q ? inp(a, "qty", 76) : "", q ? txt(a, "unit", 44) : "", q ? inp(a, "rate", 60) : "", q ? "" : inp(a, "units", 50), q ? "" : inp(a, "hpd", 50), sel(a, "from", mo), sel(a, "to", mo), delBtn(P.da, i)].map(td)); }))),
        ro() ? "" : btn("Add Activity", () => { P.da.push({ group: "Development", name: "New activity", cls: P.classes[0].id, method: "alloc", qty: 0, unit: "", rate: 0, units: 1, hpd: 8, from: 3, to: 10 }); draw(); }),
        h("p", { class: "muted small" }, "Quantity basis: hours = quantity ÷ rate per hour, spread over the months. Allocation basis: hours = units × hours per day × days in the months.")));
    calc();
  };
  const save = async () => { try { await setParam(PY, "equip_plan", JSON.stringify(P)); toast("Equipment plan saved"); redraw(); } catch (e) { toast(e.message, true); } };
  const reset = async () => { if (await confirmBox("Replace every equipment plan input on screen with the starting defaults? Nothing is saved until you press Save Equipment Plan.", "Reset")) { for (const k of Object.keys(P)) delete P[k]; Object.assign(P, EQ_DEF()); draw(); } };
  root.append(card(`${PY} Equipment Plan`, h("p", { class: "muted small" }, `Whole-site equipment complement for the ${PY} Operations Plan. Material movement is sized from productivity: bucket load, cycle time and delays. Development and environmental hours come from quantities or allocations. ${saved ? "" : "The inputs shown are starting defaults, not measured values: Mine Planning and Engineering should correct distances, speeds, bucket loads, delays and rates before this is used."}`),
    ro() ? h("span", { class: "chip" }, "View Only") : h("div", { class: "bar" }, btn("Save Equipment Plan", save, "primary"), btn("Reset to Defaults", reset)), out), box);
  draw();
}

/* ---------- 3. Resource Plan ---------- */
function resourceTab(root, PY, redraw) {
  const b = baseline(PY - 1), T = targets(PY), X = months(PY), v = (p, k) => num(T[p]?.[k]?.target);
  if (!X.some((m) => v(m.p, K.ore) + v(m.p, K.waste) > 0)) return root.append(card(`${PY} Resource Plan`, h("p", { class: "muted" }, "Save the Operations Plan first. Fuel, equipment hours and man-hours are derived from its monthly targets.")));
  const P = { mine: num(param(PY, "mine_l_per_wmt", isFinite(b.mineRate) ? b.mineRate.toFixed(3) : "1")), marine: num(param(PY, "marine_l_per_wmt", isFinite(b.marineRate) ? b.marineRate.toFixed(3) : "0")), cover: num(param(PY, "fuel_cover_days", "15")), own: num(param(PY, "inhouse_share_pct", isFinite(b.ownShare) ? String(Math.round(b.ownShare * 100)) : "100")), mh: num(param(PY, "manhours_per_wmt", isFinite(b.mhRate) ? b.mhRate.toFixed(4) : "0")) };
  const body = h("div", {});
  const draw = () => {
    const R = X.map((m) => { const moved = v(m.p, K.ore) + v(m.p, K.waste), ship = v(m.p, K.ship); return { ...m, moved, ship, own: (moved * P.own) / 100, mine: ((moved * P.own) / 100) * P.mine, marine: ship * P.marine, mh: moved * P.mh }; }), S = (f) => R.reduce((a, r) => a + f(r), 0);
    const moved = S((r) => r.moved), fuel = S((r) => r.mine + r.marine), peak = R.reduce((a, r) => (r.mine + r.marine > a.mine + a.marine ? r : a), R[0]), peakDay = (peak.mine + peak.marine) / peak.days;
    body.replaceChildren(
      kpiCards([{ label: "Fuel Required", value: n0(fuel), unit: "L", sub: `mine ${n0(S((r) => r.mine))} · marine ${n0(S((r) => r.marine))}` }, { label: "Peak Month", value: n0(peak.mine + peak.marine), unit: "L", sub: `${peak.label} · ${n0(peakDay)} L/day` },
        { label: "Minimum Stock at Peak", value: n0(peakDay * P.cover), unit: "L", sub: `${P.cover} days of cover` }, { label: "Man-hours", value: P.mh ? n0(S((r) => r.mh)) : "–", sub: P.mh ? `${P.mh} per WMT moved` : "set a rate, or enter Safety reports" }]),
      h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Month", "WMT moved", "In-house WMT", "Shipped WMT", "Mine fuel (L)", "Marine fuel (L)", "Total fuel (L)", "Avg L/day", "Man-hours"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, R.map((r) => h("tr", {}, [r.label, n0(r.moved), n0(r.own), n0(r.ship), n0(r.mine), n0(r.marine), n0(r.mine + r.marine), n0((r.mine + r.marine) / r.days), P.mh ? n0(r.mh) : "–"].map((x, i) => h("td", { class: i ? "r" : "" }, x))))),
        h("tfoot", {}, h("tr", {}, ["Total", n0(moved), n0(S((r) => r.own)), n0(S((r) => r.ship)), n0(S((r) => r.mine)), n0(S((r) => r.marine)), n0(fuel), "", P.mh ? n0(S((r) => r.mh)) : "–"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))))),
      card("Equipment Hours Required", (() => { const R = equipCalc(eqLoad(PY), X.map((m) => ({ ...m, ore: v(m.p, K.ore), waste: v(m.p, K.waste), ship: v(m.p, K.ship) })));
        return h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Class", "Material movement h", "Development h", "Environmental h", "Total h", "Units required (peak)", "In register"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
          h("tbody", {}, R.need.map((n) => h("tr", {}, [n.c.name, n0(n.mm), n0(n.dev), n0(n.env), n0(n.total), String(n.units), String(inReg(n.c))].map((x, i) => h("td", { class: i ? "r" : "" }, x))))))); })(),
        h("p", { class: "muted small" }, `From the Equipment Plan tab (cycle time for material movement, quantities or allocations for development and environmental work)${param(PY, "equip_plan", "") === "" ? "; its inputs are still the starting defaults" : ""}.`)));
  };
  const rate = (label, k, key) => h("label", { class: "row" }, label + " ", numIn(P[k], (x) => { P[k] = x; draw(); }, 84));
  const save = async () => { try { for (const [k, key] of [["own", "inhouse_share_pct"], ["mine", "mine_l_per_wmt"], ["marine", "marine_l_per_wmt"], ["cover", "fuel_cover_days"], ["mh", "manhours_per_wmt"]]) await setParam(PY, key, P[k]);
    const n = await saveTargets(X.flatMap((m) => { const moved = v(m.p, K.ore) + v(m.p, K.waste); return [[m.p, K.fmine, Math.round(((moved * P.own) / 100) * P.mine)], [m.p, K.fmar, Math.round(v(m.p, K.ship) * P.marine)], [m.p, K.mh, Math.round(moved * P.mh)]]; })); toast(`Resource targets saved (${n} changed)`); redraw(); } catch (e) { toast(e.message, true); } };
  root.append(card(`${PY} Resource Plan`, h("p", { class: "muted small" }, `Derived from the Operations Plan with ${PY - 1} baseline rates. Site fuel covers in-house work only (contractors buy their own fuel), so mine fuel = WMT moved × in-house share × litres per in-house WMT. Change a rate to test a scenario; Save stores the rates and the monthly fuel and man-hour targets.`),
    h("div", { class: "bar" }, rate("In-house share of WMT moved %", "own"), rate("Mine L per in-house WMT", "mine"), rate("Marine L per WMT shipped", "marine"), rate("Fuel cover (days)", "cover"), rate("Man-hours per WMT moved", "mh"), ro() ? "" : btn("Save Resource Targets", save, "primary")), body));
  draw();
}

/* ---------- 4. Annual programs ---------- */
const PROG = {
  ASDMP: { name: "Annual Social Development and Management Program", dept: "Community Relations", basis: "Operating cost", minPct: 1.5, minNote: "1.5% of operating cost: 75% host and neighbouring communities, 10% IEC, 15% mining technology and geosciences",
    split: [["Host and Neighbouring Communities", 75], ["Information, Education and Communication", 10], ["Mining Technology and Geosciences", 15]],
    tpl: [["Host and Neighbouring Communities – Human Resource Development", ["Skills and livelihood training", "Capacity building of community organizations"]], ["Host and Neighbouring Communities – Enterprise Development", ["Livelihood projects and market linkage"]],
      ["Host and Neighbouring Communities – Infrastructure and Support Services", ["Farm-to-market road and bridge repair", "Water system and electrification support"]], ["Host and Neighbouring Communities – Education", ["Scholarship grants", "School supplies and facility support"]],
      ["Host and Neighbouring Communities – Health", ["Medical and dental mission", "Health centre supplies and medicines"]], ["Host and Neighbouring Communities – Socio-cultural Values", ["Support to cultural and community events"]],
      ["Information, Education and Communication", ["Community IEC sessions on responsible mining", "IEC materials and stakeholder site visits"]], ["Mining Technology and Geosciences", ["Research and study grant", "Technical training and seminars"]]] },
  AEPEP: { name: "Annual Environmental Protection and Enhancement Program", dept: "Environment (MEPEO)", basis: "Direct mining and milling cost", minPct: 3, minNote: "about 3–5% of direct mining and milling cost",
    tpl: [["Land Protection and Rehabilitation", ["Progressive rehabilitation of mined-out areas (ha)", "Nursery operation and seedling production", "Reforestation and maintenance of planted areas", "Topsoil recovery and stockpiling", "Slope stabilization and erosion control"]],
      ["Water Protection", ["Construction and desilting of settling ponds", "Drainage and silt-trap maintenance", "Water quality monitoring (TSS, pH, Cr6+)"]], ["Air Quality and Noise", ["Road watering and dust suppression", "Ambient air and noise monitoring"]],
      ["Waste Management", ["Solid waste segregation and disposal", "Hazardous waste (used oil, batteries) storage and hauling"]], ["Conservation Values", ["Biodiversity monitoring", "Coastal and marine protection activities"]],
      ["Environmental Monitoring and Compliance", ["MMT quarterly monitoring", "Self-monitoring and compliance reports"]], ["Environmental Research and IEC", ["Environmental research", "Environmental awareness training"]]] },
  ASHP: { name: "Annual Safety and Health Program", dept: "Safety and Health", basis: null, minPct: 0, minNote: "no fixed percentage; budget follows the activities",
    tpl: [["Leadership and Administration", ["Central Safety and Health Committee meetings", "Safety policy review and communication"]], ["Training", ["Safety orientation of new employees and contractors", "First aid and basic life support training", "Equipment operator and defensive driving training"]],
      ["Planned Inspections and Maintenance", ["Workplace and equipment safety inspections", "Pre-start checks and equipment certification"]], ["Emergency Preparedness", ["Emergency response team training", "Fire, earthquake and spill drills", "Emergency equipment inspection"]],
      ["Health Control and Services", ["Annual physical examination", "Clinic operation and medicines", "Drinking water potability testing"]], ["Personal Protective Equipment", ["PPE issuance and replacement"]],
      ["Accident Investigation and Reporting", ["Incident investigation and monthly reports to MGB"]], ["Safety Promotion", ["Toolbox meetings", "Safety campaigns and signage"]], ["Workplace Monitoring", ["Noise, dust and illumination monitoring"]], ["Contractor Safety", ["Contractor safety audits"]]] },
};
const budgetOk = {};   // program → true/false, asked once per session for superintendents
async function canBudget(pg) {
  const r = Auth.role(); if (["admin", "om", "rmm", "gm", "president"].includes(r)) return true; if (r !== "superintendent") return false;
  if (pg in budgetOk) return budgetOk[pg];
  try { budgetOk[pg] = !!(await Auth.rpc("can_budget", { p_program: pg })); } catch { return false; } return budgetOk[pg];
}
function programTab(root, PY, pg, redraw) {
  const D = PROG[pg], acts = () => DB.live("plan_activity").filter((a) => +a.year === PY && a.program === pg), top = h("div", {}), bud = h("div", {});
  const qs = (a) => ["q1", "q2", "q3", "q4"].filter((q) => a[q]).map((q) => q.toUpperCase()).join(" ");
  const report = (withBudget) => { const B = new Map(DB.live("plan_budget").map((x) => [x.activity_id, x])), L = acts().sort((a, b) => a.component.localeCompare(b.component) || a.activity.localeCompare(b.activity));
    const cols = [{ l: "Component" }, { l: "Activity / Project" }, { l: "Location / Beneficiary" }, { l: "Unit" }, { l: "Target", num: 1 }, { l: "Schedule" }, { l: "Accomplished", num: 1 }, { l: "Status" }, { l: "Responsible" }];
    const rows = L.map((a) => [a.component, a.activity, a.location || "", a.unit || "", a.target_qty ?? "", qs(a), a.done_qty ?? "", a.status || "", a.responsible || ""]);
    if (withBudget) { cols.push({ l: "Budget (PHP)", num: 1, dp: 2 }, { l: "Spent (PHP)", num: 1, dp: 2 }); rows.forEach((r, i) => r.push(num(B.get(L[i].id)?.budget_php), num(B.get(L[i].id)?.spent_php))); }
    return { title: `${pg} ${PY}`, sub: D.name, cols, rows, foot: withBudget ? ["Total", "", "", "", "", "", "", "", "", rows.reduce((a, r) => a + r[9], 0), rows.reduce((a, r) => a + r[10], 0)] : undefined }; };
  const drawTop = () => { const L = acts(), done = L.filter((a) => a.status === "Done").length, on = L.filter((a) => a.status === "Ongoing").length;
    top.replaceChildren(kpiCards([{ label: "Activities", value: String(L.length), sub: `${new Set(L.map((a) => a.component)).size} component(s)` }, { label: "Done", value: String(done), sub: L.length ? `${Math.round((done / L.length) * 100)}% of activities` : "" }, { label: "Ongoing", value: String(on) }, { label: "Not Started", value: String(L.filter((a) => !a.status || a.status === "Not started").length) }])); };
  const loadTpl = async () => { try { await DB.saveMany("plan_activity", D.tpl.flatMap(([c, as]) => as.map((a) => [{ year: PY, program: pg, component: c, activity: a, status: "Not started" }, null]))); toast("Standard activities loaded. Edit targets, schedule and responsible."); redraw(); } catch (e) { toast(e.message, true); } };
  const out = (kind) => async () => { try { const R = report(await canBudget(pg)); await (kind === "pdf" ? toPdf : toXlsx)(R, `${PY}-01-01`, `${PY}-12-31`); } catch (e) { toast(e.message, true); } };
  const drawBudget = async () => {
    if (!(await canBudget(pg))) return bud.replaceChildren(card("Budget", h("p", { class: "muted" }, `Budgets are visible only to the Administrator, Operations Manager, Resident Mine Manager and the ${D.dept} superintendent.`)));
    const L = acts().sort((a, b) => a.component.localeCompare(b.component) || a.activity.localeCompare(b.activity)), cur = new Map(DB.live("plan_budget").map((x) => [x.activity_id, x])), E = Object.fromEntries(L.map((a) => [a.id, { b: num(cur.get(a.id)?.budget_php), s: num(cur.get(a.id)?.spent_php) }]));
    const top3 = ["admin", "om", "rmm"].includes(Auth.role()), costRow = D.basis && DB.live("plan_cost").find((c) => +c.year === PY && c.basis === D.basis); let cost = num(costRow?.amount_php);
    const sum = h("div", {});
    const sums = () => { const tb = L.reduce((a, x) => a + E[x.id].b, 0), ts = L.reduce((a, x) => a + E[x.id].s, 0), min = D.minPct && cost ? (cost * D.minPct) / 100 : NaN;
      const items = [{ label: "Budget", value: "₱" + n0(tb), sub: `${L.length} activity(ies)` }, { label: "Spent", value: "₱" + n0(ts), sub: tb ? `${Math.round((ts / tb) * 100)}% of budget` : "" }];
      if (D.minPct) items.push({ label: `Minimum (${D.minPct}%)`, value: isFinite(min) ? "₱" + n0(min) : "–", sub: isFinite(min) ? (tb >= min ? "budget meets the minimum" : `short by ₱${n0(min - tb)}`) : top3 ? `enter the ${PY} ${D.basis.toLowerCase()}` : "cost basis not set", tone: isFinite(min) && tb < min ? "bad" : "" });
      const kids = [kpiCards(items)];
      if (D.split && tb) kids.push(h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Allocation", "Required share", "Budget (PHP)", "Actual share"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, D.split.map(([nm, p]) => { const x = L.filter((a) => a.component.startsWith(nm)).reduce((a, r) => a + E[r.id].b, 0); return h("tr", {}, [nm, p + "%", n0(x), Math.round((x / tb) * 100) + "%"].map((c, i) => h("td", { class: i ? "r" : "" }, c))); })))));
      sum.replaceChildren(...kids); };
    const costIn = D.basis && top3 ? numIn(cost, (x) => { cost = x; sums(); }, 150) : null;
    const save = async () => { try { const ops = L.filter((a) => { const c = cur.get(a.id); return c ? num(c.budget_php) !== E[a.id].b || num(c.spent_php) !== E[a.id].s : E[a.id].b || E[a.id].s; }).map((a) => [{ activity_id: a.id, year: PY, program: pg, budget_php: E[a.id].b, spent_php: E[a.id].s }, cur.get(a.id) || null]);
      if (ops.length) await DB.saveMany("plan_budget", ops); if (costIn && cost !== num(costRow?.amount_php)) await DB.save("plan_cost", { year: PY, basis: D.basis, amount_php: cost }, costRow || null); toast(`Budget saved (${ops.length} line(s) changed)`); drawBudget(); } catch (e) { toast(e.message, true); } };
    bud.replaceChildren(card("Budget (Restricted)", h("p", { class: "muted small" }, `Legal minimum as I understand it: ${D.minNote}. Confirm the current MGB rule with your ${D.dept} head before filing.`),
      h("div", { class: "bar" }, costIn ? h("label", { class: "row" }, `${PY} ${D.basis} (PHP) `, costIn) : "", ro() ? "" : btn("Save Budget", save, "primary")), sum,
      L.length ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Component", "Activity", "Budget (PHP)", "Spent (PHP)"].map((x, i) => h("th", { class: i > 1 ? "r" : "" }, x)))),
        h("tbody", {}, L.map((a) => h("tr", {}, h("td", {}, a.component), h("td", {}, a.activity), h("td", { class: "r" }, numIn(E[a.id].b, (x) => { E[a.id].b = x; sums(); }, 130)), h("td", { class: "r" }, numIn(E[a.id].s, (x) => { E[a.id].s = x; sums(); }, 130))))))) : h("p", { class: "muted" }, "Add activities first.")));
    sums();
  };
  root.append(h("p", { class: "muted small" }, `${D.name}, ${PY}. Owner: ${D.dept}. Tick the quarters an activity is scheduled in; update Accomplished and Status as the year goes.`), top,
    card(`${pg} Activities`, listView("plan_activity", { rows: acts, sort: (a, b) => a.component.localeCompare(b.component) || a.activity.localeCompare(b.activity), defaults: () => ({ year: PY, program: pg }), form: { hide: ["year", "program"] }, manual: false,
      extra: [!acts().length && !ro() ? btn("Load Standard Activities", loadTpl) : "", h("button", { class: "btn", "data-plan-pdf": pg, onclick: out("pdf") }, "Program PDF"), h("button", { class: "btn", onclick: out("xlsx") }, "Program Excel")].filter(Boolean), onDraw: () => { drawTop(); } })), bud);
  drawTop(); drawBudget();
  DB.subscribe((t) => { if (root.isConnected && t === "plan_activity") drawBudget(); });
}

/** the Planning page */
export function planning(root) {
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const MODS = [["base", "Baseline"], ["ops", "Operations Plan"], ["blocks", "Mine Blocks"], ["equip", "Equipment Plan"], ["res", "Resource Plan"], ["ASDMP", "ASDMP"], ["AEPEP", "AEPEP"], ["ASHP", "ASHP"]];
  const draw = () => {
    const PY = planYear(), m = MODS.some((x) => x[0] === pref("plan_mod", "base")) ? pref("plan_mod", "base") : "base", pane = h("div", { class: "dash" }), cy = new Date().getFullYear();
    const ys = h("select", { title: "Plan year", onchange: (e) => { setPref("plan_year", e.target.value); draw(); } }, [...new Set([cy, cy + 1, cy + 2, PY])].sort().map((y) => h("option", { value: y, selected: y === PY }, `Plan year ${y}`)));
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("plan_mod", k); draw(); } }, k === "base" ? `${PY - 1} Baseline` : l)), h("span", { style: "margin-left:auto" }, ys));
    body.replaceChildren(pane);
    if (m === "base") baselineTab(pane, PY, draw); else if (m === "ops") opsTab(pane, PY, draw); else if (m === "blocks") blocksTab(pane, PY, draw); else if (m === "equip") equipTab(pane, PY, draw); else if (m === "res") resourceTab(pane, PY, draw); else programTab(pane, PY, m, draw);
  };
  root.append(tabs, body); draw();
}
