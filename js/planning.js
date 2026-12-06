// Planning (v0.2.63): the previous year is the baseline; the plan year gets an Operations Plan (monthly targets), a Resource Plan derived from it,
// and the three annual programs: ASDMP (social development), AEPEP (environment) and ASHP (safety and health).
// Monthly targets live in plan_target (the Executive Dashboard reads them). Peso budgets live in plan_budget / plan_cost, which the server shows only to
// Admin, OM, RMM and the superintendent of the program's department.
import { prodRows, tfOf, dsrTf } from "./tf.js";
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast, confirmBox } from "./ui.js";
import { listView } from "./list.js";
import { kpiCards, bars, panelT, legend, C } from "./prodcharts.js";
import { typeKpis } from "./eur.js";
import { toPdf, toXlsx } from "./reports.js";
import { canEdit } from "./access.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0"), num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–"), n2 = (x) => (isFinite(x) ? x.toFixed(2) : "–");
const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
const K = { ore: "Ore mined (WMT)", lim: "Limonite (WMT)", mar: "Marginal (WMT)", sap: "Saprolite (WMT)", waste: "Waste (WMT)", ship: "Ore shipped (WMT)", shipN: "Shipments (no.)", op: "Operating month", fmine: "Fuel: mine (L)", fmar: "Fuel: marine (L)", mh: "Man-hours" };
const planYear = () => +pref("plan_year", String(new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear()));
const months = (y) => MON.map((l, i) => ({ p: `${y}-${pad(i + 1)}`, label: l, days: new Date(y, i + 1, 0).getDate() }));

/* ---------- baseline: the actuals of a year ---------- */
export function baseline(B) {
  const M = Object.fromEntries(months(B).map((m) => [m.p, { ...m, ore: 0, lim: 0, mar: 0, sap: 0, un: 0, waste: 0, ship: 0, shipN: 0, mine: 0, marine: 0, mh: 0 }]));
  for (const r of prodRows()) { const x = M[String(r.period || "").slice(0, 7)]; if (!x) continue;
    const lim = num(r.limonite_wmt), sap = num(r.saprolite_wmt), mar = num(r.transition_wmt) + num(r.lowgrade_wmt), ore = num(r.ore_wmt) || lim + sap + mar;
    x.ore += ore; x.lim += lim; x.sap += sap; x.mar += mar; x.un += Math.max(0, ore - lim - sap - mar); x.waste += num(r.waste_wmt) + num(r.topsoil_wmt); }
  let shipT = 0, shipN = 0;
  for (const n of DB.live("nomination")) { if (n.state !== "completed" || !(+n.bl_qty_wmt > 0)) continue; const p = String(n.sailed_at || n.completed_at || "").slice(0, 7); if (!p.startsWith(B + "-")) continue; M[p].ship += +n.bl_qty_wmt; M[p].shipN++; shipT += +n.bl_qty_wmt; shipN++; }
  for (const r of DB.live("fuel_txn")) { const x = M[String(r.txn_date).slice(0, 7)]; if (!x || r.txn_type !== "Issuance") continue; if (r.craft_id) x.marine += num(r.liters); else x.mine += num(r.liters); }
  for (const r of DB.live("safety_monthly")) { const x = M[String(r.period || "").slice(0, 7)]; if (x) x.mh += num(r.manhours); }
  const L = Object.values(M), op = L.filter((m) => m.ore + m.waste > 0), s = (f, A = L) => A.reduce((a, m) => a + f(m), 0);
  const T = { ore: s((m) => m.ore), lim: s((m) => m.lim), mar: s((m) => m.mar), sap: s((m) => m.sap), un: s((m) => m.un), waste: s((m) => m.waste), mine: s((m) => m.mine), marine: s((m) => m.marine), mh: s((m) => m.mh), ship: shipT, shipN, days: s((m) => m.days, op) };
  const eq = typeKpis(`${B}-01-01`, `${B}-12-31`);
  return { B, M, L, op, T, eq, moved: T.ore + T.waste, sr: T.waste / T.ore, orePerDay: T.ore / T.days, avgShip: shipN ? shipT / shipN : NaN,
    mineRate: T.mine / (T.ore + T.waste), marineRate: shipT ? T.marine / shipT : NaN, mhRate: T.mh ? T.mh / (T.ore + T.waste) : NaN, has: T.ore + T.waste > 0 };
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
      { label: "Ore Shipped", value: n0(b.T.ship), unit: "WMT", sub: `${b.T.shipN} shipment(s) · avg ${n0(b.avgShip)} WMT` }, { label: "Mine Fuel Rate", value: n2(b.mineRate), unit: "L/WMT", sub: `${n0(b.T.mine)} L, excludes marine` },
      { label: "Marine Fuel", value: n0(b.T.marine), unit: "L", sub: isFinite(b.marineRate) ? `${n2(b.marineRate)} L per WMT shipped` : "no shipments recorded" }, { label: "Man-hours", value: b.T.mh ? n0(b.T.mh) : "–", sub: b.T.mh ? `${n2(b.mhRate)} per WMT moved` : "no Safety reports" }]),
    h("div", { class: "cgrid" }, panelT(`Ore and Waste by Month, ${PY - 1}`, "WMT per month", "", bars(X, [{ name: "Ore", color: C[0], get: (m) => m.ore }, { name: "Waste", color: C[1], get: (m) => m.waste }], "WMT", n0), legend([[C[0], "Ore"], [C[1], "Waste"]])),
      panelT(`Fuel Issued by Month, ${PY - 1}`, "Litres, mine and marine", "", bars(X, [{ name: "Mine", color: C[1], get: (m) => m.mine }, { name: "Marine", color: C[2], get: (m) => m.marine }], "L", n0), legend([[C[1], "Mine"], [C[2], "Marine"]]))),
    card("Equipment Baseline", b.eq.length ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Type", "Units", "Operating h", "h per 1,000 WMT moved", "MA", "UA"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, b.eq.map((o) => h("tr", {}, [o.ty.replace(/_/g, " "), o.units, n0(o.opc), n2((o.opc / b.moved) * 1000), isFinite(o.MA) ? Math.round(o.MA) + "%" : "–", isFinite(o.UA) ? Math.round(o.UA) + "%" : "–"].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))))) : h("p", { class: "muted" }, `No ${PY - 1} EUR data.`),
      h("p", { class: "muted small" }, "Dump trucks are not in the 2026 EUR data, so they are not in this baseline.")));
}

/* ---------- 2. Operations Plan ---------- */
function opsTab(root, PY, redraw) {
  const b = baseline(PY - 1), T = targets(PY), X = months(PY), has = Object.keys(T).length > 0;
  const G = X.map((m) => { const t = T[m.p] || {}, v = (k) => num(t[k]?.target); return { ...m, op: has ? v(K.op) > 0 || v(K.lim) + v(K.mar) + v(K.sap) + v(K.waste) > 0 : false, lim: v(K.lim), mar: v(K.mar), sap: v(K.sap), waste: v(K.waste), ship: v(K.ship), shipN: v(K.shipN) }; });
  const body = h("div", {}), gOre = h("input", { type: "number", step: "any", value: param(PY, "ore_change_pct", "0"), style: "width:70px" }), gW = h("input", { type: "number", step: "any", value: param(PY, "waste_change_pct", "0"), style: "width:70px" });
  let dirty = false;
  const draw = () => {
    const ore = (r) => r.lim + r.mar + r.sap, S = (f) => G.reduce((a, r) => a + f(r), 0), tOre = S(ore), tW = S((r) => r.waste);
    const cell = (r, k) => h("td", { class: "r" }, numIn(r[k], (v) => { r[k] = v; dirty = true; sums(); }));
    const oreC = {}, srC = {}, foot = h("tr", {});
    const sums = () => { for (const r of G) { oreC[r.p].textContent = n0(ore(r)); srC[r.p].textContent = ore(r) ? n2(r.waste / ore(r)) : "–"; }
      const o = S(ore), w = S((r) => r.waste); foot.replaceChildren(...["Total", `${G.filter((r) => r.op).length} mo.`, n0(S((r) => r.lim)), n0(S((r) => r.mar)), n0(S((r) => r.sap)), n0(o), n0(w), o ? n2(w / o) : "–", n0(S((r) => r.shipN)), n0(S((r) => r.ship)), n0(b.T.ore)].map((x, i) => h("th", { class: i ? "r" : "" }, x))); };
    body.replaceChildren(
      kpiCards([{ label: `${PY} Ore Target`, value: n0(tOre), unit: "WMT", sub: b.T.ore ? `${tOre >= b.T.ore ? "+" : "−"}${Math.abs(Math.round(((tOre - b.T.ore) / b.T.ore) * 100))}% vs ${PY - 1} baseline` : "" }, { label: "Waste Target", value: n0(tW), unit: "WMT", sub: `stripping ratio ${tOre ? n2(tW / tOre) : "–"} : 1` },
        { label: "Shipment Target", value: n0(S((r) => r.ship)), unit: "WMT", sub: `${n0(S((r) => r.shipN))} shipment(s)` }, { label: "Operating Months", value: String(G.filter((r) => r.op).length), sub: G.filter((r) => r.op).map((r) => r.label).join(" ") || "none set" }]),
      h("div", { class: "tbl" }, h("table", { class: "rep-t plan-grid" },
        h("thead", {}, h("tr", {}, ["Month", "Operating", "Limonite", "Marginal", "Saprolite", "Total ore", "Waste", "Stripping ratio", "Shipments", "Shipped WMT", `${PY - 1} ore`].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, G.map((r) => { const cb = h("input", { type: "checkbox", checked: r.op, disabled: ro(), "aria-label": `${r.label} operating` }); cb.onchange = () => { r.op = cb.checked; dirty = true; sums(); };
          return h("tr", {}, h("td", {}, h("b", {}, r.label)), h("td", { class: "r" }, cb), cell(r, "lim"), cell(r, "mar"), cell(r, "sap"), (oreC[r.p] = h("td", { class: "r" })), cell(r, "waste"), (srC[r.p] = h("td", { class: "r" })), cell(r, "shipN"), cell(r, "ship"), h("td", { class: "r muted" }, n0(b.M[`${PY - 1}${r.p.slice(4)}`]?.ore))); })),
        h("tfoot", {}, foot))),
      h("div", { class: "cgrid" }, panelT(`${PY} Plan vs ${PY - 1} Baseline`, "Ore WMT per month", "", bars(X, [{ name: `${PY - 1}`, color: "#9AA8B8", get: (m) => b.M[`${PY - 1}${m.p.slice(4)}`]?.ore || 0 }, { name: `${PY} plan`, color: C[0], get: (m) => { const r = G.find((x) => x.p === m.p); return ore(r); } }], "WMT", n0), legend([["#9AA8B8", `${PY - 1} baseline`], [C[0], `${PY} plan`]]))));
    sums();
  };
  const prefill = async () => {
    if (!b.has) return toast(`No ${PY - 1} production to pre-fill from`, true);
    if (has && !(await confirmBox(`Replace the ${PY} monthly targets on screen with the ${PY - 1} baseline adjusted by the change %? Nothing is saved until you press Save Plan.`, "Pre-fill"))) return;
    const g = 1 + num(gOre.value) / 100, gw = 1 + num(gW.value) / 100; let tOre = 0;
    for (const r of G) { const m = b.M[`${PY - 1}${r.p.slice(4)}`], split = m.lim + m.mar + m.sap;   // ore entered without a split follows the month's split, else saprolite
      const f = (x) => Math.round((split ? x + m.un * (x / split) : 0) * g); r.lim = f(m.lim); r.mar = f(m.mar); r.sap = split ? f(m.sap) : Math.round(m.un * g); r.waste = Math.round(m.waste * gw); r.op = m.ore + m.waste > 0; tOre += r.lim + r.mar + r.sap; }
    const shipT = b.T.ship * g; for (const r of G) { const o = r.lim + r.mar + r.sap; r.ship = tOre ? Math.round((shipT * o) / tOre) : 0; r.shipN = isFinite(b.avgShip) && b.avgShip > 0 ? Math.round(r.ship / b.avgShip) : 0; }
    dirty = true; draw(); toast("Pre-filled from the baseline. Review, then Save Plan.");
  };
  const save = async () => {
    const list = []; for (const r of G) list.push([r.p, K.lim, r.lim], [r.p, K.mar, r.mar], [r.p, K.sap, r.sap], [r.p, K.ore, r.lim + r.mar + r.sap], [r.p, K.waste, r.waste], [r.p, K.ship, r.ship], [r.p, K.shipN, r.shipN], [r.p, K.op, r.op ? 1 : 0]);
    try { const n = await saveTargets(list); await setParam(PY, "ore_change_pct", gOre.value || 0); await setParam(PY, "waste_change_pct", gW.value || 0); dirty = false; toast(n ? `Plan saved (${n} target(s) changed)` : "No changes to save"); redraw(); } catch (e) { toast(e.message, true); }
  };
  root.append(card(`${PY} Operations Plan`,
    h("p", { class: "muted small" }, `Monthly targets in WMT, set by Mine Planning and Engineering. They become the plan lines and "% of plan" on the Executive Dashboard. Shipments spread in proportion to planned ore until you edit them.`),
    ro() ? h("span", { class: "chip" }, "View Only") : h("div", { class: "bar" }, h("label", { class: "row" }, "Ore change % ", gOre), h("label", { class: "row" }, "Waste change % ", gW), btn(`Pre-fill from ${PY - 1} Baseline`, prefill), btn("Save Plan", save, "primary")), body));
  draw();
}

/* ---------- 3. Resource Plan ---------- */
function resourceTab(root, PY, redraw) {
  const b = baseline(PY - 1), T = targets(PY), X = months(PY), v = (p, k) => num(T[p]?.[k]?.target);
  if (!X.some((m) => v(m.p, K.ore) + v(m.p, K.waste) > 0)) return root.append(card(`${PY} Resource Plan`, h("p", { class: "muted" }, "Save the Operations Plan first. Fuel, equipment hours and man-hours are derived from its monthly targets.")));
  const P = { mine: num(param(PY, "mine_l_per_wmt", isFinite(b.mineRate) ? b.mineRate.toFixed(3) : "1")), marine: num(param(PY, "marine_l_per_wmt", isFinite(b.marineRate) ? b.marineRate.toFixed(3) : "0")), cover: num(param(PY, "fuel_cover_days", "15")), mh: num(param(PY, "manhours_per_wmt", isFinite(b.mhRate) ? b.mhRate.toFixed(4) : "0")) };
  const body = h("div", {});
  const draw = () => {
    const R = X.map((m) => { const moved = v(m.p, K.ore) + v(m.p, K.waste), ship = v(m.p, K.ship); return { ...m, moved, ship, mine: moved * P.mine, marine: ship * P.marine, mh: moved * P.mh }; }), S = (f) => R.reduce((a, r) => a + f(r), 0);
    const moved = S((r) => r.moved), fuel = S((r) => r.mine + r.marine), peak = R.reduce((a, r) => (r.mine + r.marine > a.mine + a.marine ? r : a), R[0]), peakDay = (peak.mine + peak.marine) / peak.days;
    body.replaceChildren(
      kpiCards([{ label: "Fuel Required", value: n0(fuel), unit: "L", sub: `mine ${n0(S((r) => r.mine))} · marine ${n0(S((r) => r.marine))}` }, { label: "Peak Month", value: n0(peak.mine + peak.marine), unit: "L", sub: `${peak.label} · ${n0(peakDay)} L/day` },
        { label: "Minimum Stock at Peak", value: n0(peakDay * P.cover), unit: "L", sub: `${P.cover} days of cover` }, { label: "Man-hours", value: P.mh ? n0(S((r) => r.mh)) : "–", sub: P.mh ? `${P.mh} per WMT moved` : "set a rate, or enter Safety reports" }]),
      h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Month", "WMT moved", "Shipped WMT", "Mine fuel (L)", "Marine fuel (L)", "Total fuel (L)", "Avg L/day", "Man-hours"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, R.map((r) => h("tr", {}, [r.label, n0(r.moved), n0(r.ship), n0(r.mine), n0(r.marine), n0(r.mine + r.marine), n0((r.mine + r.marine) / r.days), P.mh ? n0(r.mh) : "–"].map((x, i) => h("td", { class: i ? "r" : "" }, x))))),
        h("tfoot", {}, h("tr", {}, ["Total", n0(moved), n0(S((r) => r.ship)), n0(S((r) => r.mine)), n0(S((r) => r.marine)), n0(fuel), "", P.mh ? n0(S((r) => r.mh)) : "–"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))))),
      card("Equipment Hours Required", b.eq.length && b.moved ? h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Type", `${PY - 1} units`, `${PY - 1} operating h`, "h per 1,000 WMT", `${PY} hours required`, `Units at ${PY - 1} hours per unit`].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, b.eq.map((o) => { const need = (o.opc / b.moved) * moved, per = o.units ? o.opc / o.units : NaN; return h("tr", {}, [o.ty.replace(/_/g, " "), o.units, n0(o.opc), n2((o.opc / b.moved) * 1000), n0(need), per > 0 ? String(Math.ceil(need / per)) : "–"].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))); })))) : h("p", { class: "muted" }, `No ${PY - 1} EUR data to scale from.`),
        h("p", { class: "muted small" }, `Estimate only: ${PY - 1} operating hours per WMT moved, scaled to the ${PY} plan. It assumes the same haul distances, availability and utilization; dump trucks are not included.`)));
  };
  const rate = (label, k, key) => h("label", { class: "row" }, label + " ", numIn(P[k], (x) => { P[k] = x; draw(); }, 84));
  const save = async () => { try { for (const [k, key] of [["mine", "mine_l_per_wmt"], ["marine", "marine_l_per_wmt"], ["cover", "fuel_cover_days"], ["mh", "manhours_per_wmt"]]) await setParam(PY, key, P[k]);
    const n = await saveTargets(X.flatMap((m) => { const moved = v(m.p, K.ore) + v(m.p, K.waste); return [[m.p, K.fmine, Math.round(moved * P.mine)], [m.p, K.fmar, Math.round(v(m.p, K.ship) * P.marine)], [m.p, K.mh, Math.round(moved * P.mh)]]; })); toast(`Resource targets saved (${n} changed)`); redraw(); } catch (e) { toast(e.message, true); } };
  root.append(card(`${PY} Resource Plan`, h("p", { class: "muted small" }, `Derived from the Operations Plan with ${PY - 1} baseline rates. Change a rate to test a scenario; Save stores the rates and the monthly fuel and man-hour targets.`),
    h("div", { class: "bar" }, rate("Mine L per WMT moved", "mine"), rate("Marine L per WMT shipped", "marine"), rate("Fuel cover (days)", "cover"), rate("Man-hours per WMT moved", "mh"), ro() ? "" : btn("Save Resource Targets", save, "primary")), body));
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
  const r = Auth.role(); if (["admin", "om", "rmm"].includes(r)) return true; if (r !== "superintendent") return false;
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
  const MODS = [["base", "Baseline"], ["ops", "Operations Plan"], ["res", "Resource Plan"], ["ASDMP", "ASDMP"], ["AEPEP", "AEPEP"], ["ASHP", "ASHP"]];
  const draw = () => {
    const PY = planYear(), m = MODS.some((x) => x[0] === pref("plan_mod", "base")) ? pref("plan_mod", "base") : "base", pane = h("div", { class: "dash" }), cy = new Date().getFullYear();
    const ys = h("select", { title: "Plan year", onchange: (e) => { setPref("plan_year", e.target.value); draw(); } }, [...new Set([cy, cy + 1, cy + 2, PY])].sort().map((y) => h("option", { value: y, selected: y === PY }, `Plan year ${y}`)));
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("plan_mod", k); draw(); } }, k === "base" ? `${PY - 1} Baseline` : l)), h("span", { style: "margin-left:auto" }, ys));
    body.replaceChildren(pane);
    if (m === "base") baselineTab(pane, PY, draw); else if (m === "ops") opsTab(pane, PY, draw); else if (m === "res") resourceTab(pane, PY, draw); else programTab(pane, PY, m, draw);
  };
  root.append(tabs, body); draw();
}
