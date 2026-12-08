// Executive Dashboard (v0.2.62): Production, Ore Inventory and Shipments, Fuel, Safety, with ranked insights.
// Filters: Year (the top-bar year), Period (Month / Quarter / Year to Date / Full Year), Compare With (Plan / Previous Period / Same Period Last Year).
// Every card shows the period value and the year to date; every chart shows Jan–Dec of the year with the period's months highlighted.
import { prodRows, shipAlloc, directOf, inHouse } from "./tf.js";
import * as DB from "./db.js";
import { h, card, toast } from "./ui.js";
import { bars, lines, panelT, legend, C, yearNow, onYear } from "./prodcharts.js";
import { IN as FIN, OUT as FOUT } from "./fuel.js";
import { canView } from "./access.js";
import { jspdf } from "./reports.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–");
const n1 = (x) => (isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) : "–");
const n2 = (x) => (isFinite(x) ? x.toFixed(2) : "–");
const P = (k, d = "") => localStorage.getItem("cpcdin_ex_" + k) ?? d, SP = (k, v) => localStorage.setItem("cpcdin_ex_" + k, v);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const daysIn = (p) => { const [y, m] = p.split("-").map(Number), t = today(); const full = new Date(y, m, 0).getDate(); return t.startsWith(p) ? +t.slice(8) : t < p ? 0 : full; };
const lastDay = (p) => { const [y, m] = p.split("-").map(Number); return `${p}-${pad(new Date(y, m, 0).getDate())}`; };
const GROUPS = [["limonite", "Limonite"], ["marginal", "Marginal"], ["saprolite", "Saprolite"], ["", "Not assigned"]];

/** the filter state and the months it covers */
export function filters() {
  const Y = String(yearNow()), t = today(), cur = t.startsWith(Y);
  const defM = cur ? `${Y}-${pad(Math.max(1, +t.slice(5, 7) - 1))}` : `${Y}-12`;
  let month = P("month", defM); if (!month.startsWith(Y)) month = defM;
  const kind = P("kind", "month"), q = +P("q", String(Math.ceil(+month.slice(5) / 3))), cmp = P("cmp", "plan");
  const mk = (a, b, y = Y) => Array.from({ length: b - a + 1 }, (_, i) => `${y}-${pad(a + i)}`);
  const m = +month.slice(5), lastM = cur ? +t.slice(5, 7) : 12;
  let range, label, prev, ytd;
  if (kind === "quarter") { range = mk(q * 3 - 2, q * 3); label = `Q${q} ${Y}`; prev = q > 1 ? mk(q * 3 - 5, q * 3 - 3) : mk(10, 12, +Y - 1); ytd = mk(1, q * 3); }
  else if (kind === "ytd") { range = mk(1, m); label = `January–${MONL[m - 1]} ${Y}`; prev = mk(1, m, +Y - 1); ytd = range; }
  else if (kind === "year") { range = mk(1, 12); label = `Full Year ${Y}`; prev = mk(1, 12, +Y - 1); ytd = mk(1, Math.min(12, lastM)); }
  else { range = [month]; label = `${MONL[m - 1]} ${Y}`; prev = m > 1 ? [`${Y}-${pad(m - 1)}`] : [`${+Y - 1}-12`]; ytd = mk(1, m); }
  const ly = range.map((p) => `${+Y - 1}${p.slice(4)}`);
  return { Y, kind, month, q, cmp, range, label, prev: cmp === "ly" ? ly : prev, ytd, end: range[range.length - 1] };
}

/* ---------- data, per month ---------- */
function model(Y) {
  const ys = [String(+Y - 1), String(Y)], M = {};
  const mo = (p) => (M[p] ||= { ore: 0, waste: 0, own: 0, lim: 0, mar: 0, sap: 0, un: 0, prodRows: 0, direct: 0, ship: 0, shipN: 0, shipG: {}, dl: 0, brw: 0, mine: 0, marine: 0, oth: 0, bal: null, mh: 0, lti: 0, mtc: 0, fac: 0, nm: 0, pd: 0, safety: false, plan: {} });
  for (const r of prodRows()) { const p = String(r.period || "").slice(0, 7); if (!ys.includes(p.slice(0, 4))) continue;
    const x = mo(p), lim = num(r.limonite_wmt), sap = num(r.saprolite_wmt), mar = num(r.transition_wmt) + num(r.lowgrade_wmt), split = lim + sap + mar, ore = num(r.ore_wmt) || split;
    x.ore += ore; x.lim += lim; x.sap += sap; x.mar += mar; x.un += Math.max(0, ore - split); x.waste += num(r.waste_wmt) + num(r.topsoil_wmt); if (inHouse(r)) x.own += ore + num(r.waste_wmt) + num(r.topsoil_wmt); x.direct += directOf(r); x.prodRows++; }
  const cls = new Map(DB.live("ore_classification").map((c) => [c.id, c]));
  const shipped = DB.live("nomination").filter((n) => n.state === "completed" && +n.bl_qty_wmt > 0);
  const alloc = shipAlloc();
  for (const a of alloc) { if (!ys.includes(a.p.slice(0, 4))) continue;
    const x = mo(a.p), n = a.n, g = cls.get(n.ore_class_id)?.material || "", q = a.wmt; x.ship += q; if (a.last) x.shipN++;
    const o = (x.shipG[g] ||= { q: 0, niq: 0, feq: 0, gq: 0 }); o.q += q; if (+n.ni_pct > 0) { o.niq += q * n.ni_pct; o.feq += q * num(n.fe_pct); o.gq += q; } }
  // fuel: one site pool; marine = issued to a sea craft
  let bal = 0; const daily = {};
  for (const r of [...DB.live("fuel_txn")].sort((a, b) => String(a.txn_date).localeCompare(String(b.txn_date)))) {
    const q = num(r.liters), p = String(r.txn_date).slice(0, 7);
    if (FIN.has(r.txn_type)) bal += q; else if (FOUT.has(r.txn_type)) bal -= q;
    if (r.txn_type === "Issuance" || r.txn_type === "External issuance") daily[r.txn_date] = (daily[r.txn_date] || 0) + q;
    if (!ys.includes(p.slice(0, 4))) continue; const x = mo(p);
    if (r.txn_type === "Delivery") x.dl += q; if (r.txn_type === "Borrowed") x.brw += q; if (r.txn_type === "External issuance" || r.txn_type === "Returned (payment)") x.oth += q;
    if (r.txn_type === "Issuance") { if (r.craft_id) x.marine += q; else x.mine += q; }
    x.bal = bal; }
  for (const r of DB.live("safety_monthly")) { const p = String(r.period || "").slice(0, 7); if (!ys.includes(p.slice(0, 4))) continue;
    const x = mo(p); x.safety = true; x.mh += num(r.manhours); x.lti += num(r.lti); x.mtc += num(r.mtc); x.fac += num(r.fac); x.nm += num(r.near_miss); x.pd += num(r.property_damage); x.lastLti = r.last_lti_date || x.lastLti; }
  for (const r of DB.live("plan_target")) { const p = String(r.period || "").slice(0, 7); if (!ys.includes(p.slice(0, 4)) || !isFinite(+r.target)) continue; const x = mo(p); x.plan[r.kpi] = (x.plan[r.kpi] || 0) + +r.target; }
  // carry the fuel balance across months with no transaction
  let last = null; for (const y of ys) for (let i = 1; i <= 12; i++) { const p = `${y}-${pad(i)}`, x = mo(p); if (x.bal === null) x.bal = last; else last = x.bal; }
  const open = {}; for (const r of DB.live("ore_stock_open").filter((r) => String(r.year) === String(Y))) { const g = cls.get(r.class_id)?.material || ""; const o = (open[g] ||= { q: 0, niq: 0, feq: 0, gq: 0 }); o.q += num(r.wmt); if (+r.ni_pct > 0) { o.niq += num(r.wmt) * r.ni_pct; o.feq += num(r.wmt) * num(r.fe_pct); o.gq += num(r.wmt); } }
  const noSail = new Set(alloc.filter((a) => !a.dated).map((a) => a.n.id)).size;
  return { M: (p) => mo(p), open, hasOpen: Object.keys(open).length > 0, daily, noSail, shipped };
}
const sum = (D, ps, f) => ps.reduce((a, p) => a + f(D.M(p)), 0);
const planOf = (D, ps, k) => { const v = ps.map((p) => D.M(p).plan[k]); return v.some((x) => x !== undefined) ? v.reduce((a, x) => a + (x || 0), 0) : null; };
const inG = (x, g) => (g === "limonite" ? x.lim : g === "marginal" ? x.mar : g === "saprolite" ? x.sap : x.un);

/* ---------- small pieces ---------- */
const chip = (text, tone = "gray") => h("span", { class: "xchip " + tone }, text);
let BASELINE = false;   // a year with no plan targets at all is a baseline year
function vsPlan(actual, plan) {
  if (plan === null || !(plan > 0)) return chip(BASELINE ? "Baseline" : "No plan");
  const r = actual / plan; return chip(`${Math.round(r * 100)}% of plan`, r >= 0.95 ? "green" : r >= 0.85 ? "amber" : "red");
}
const vsPrev = (a, b, label) => (b > 0 ? chip(`${a >= b ? "+" : "−"}${Math.abs(Math.round(((a - b) / b) * 100))}% vs ${label}`) : chip(`no ${label} data`));
const xcard = (o) => h("button", { class: "xcard" + (o.tone ? " " + o.tone : ""), onclick: o.go || null, title: o.go ? "Open the module for this period" : "" },
  h("div", { class: "xtop" }, h("span", { class: "klab" }, o.label), o.chip || ""), h("div", { class: "kval" }, o.value, o.unit ? h("span", { class: "kunit" }, " " + o.unit) : ""), o.sub ? h("div", { class: "ksub" }, o.sub) : "");
const xsec = (num_, title, sub, link, go, ...kids) => h("section", { class: "xsec" }, h("div", { class: "xhead" }, h("div", {}, h("h2", {}, `${num_}. ${title}`), h("div", { class: "dsub" }, sub)),
  go ? h("button", { class: "xlink", onclick: go }, `Open ${link} →`) : ""), ...kids);

/** Executive Dashboard */
export function executive(root, go) {
  const body = h("div", { class: "xdash" });
  const draw = () => {
    const F = filters(), D = model(F.Y), R = F.range, YTD = F.ytd, inR = (p) => R.includes(p);
    const X = MON.map((l, i) => ({ p: `${F.Y}-${pad(i + 1)}`, label: l })), opt = { isPicked: (m) => inR(m.p), onPick: (m) => { SP("kind", "month"); SP("month", m.p); draw(); } };
    const ytdTxt = F.kind === "month" || F.kind === "quarter";
    const cmpOf = (a, b, planK) => (F.cmp === "plan" ? (planK ? vsPlan(a, planOf(D, R, planK)) : "") : vsPrev(a, b, F.cmp === "ly" ? "last year" : "previous"));
    const insights = [], gaps = [];
    BASELINE = !X.some((m) => Object.keys(D.M(m.p).plan).length);

    /* production */
    const pr = { ore: sum(D, R, (x) => x.ore), waste: sum(D, R, (x) => x.waste) }, prY = { ore: sum(D, YTD, (x) => x.ore), waste: sum(D, YTD, (x) => x.waste) }, prP = { ore: sum(D, F.prev, (x) => x.ore), waste: sum(D, F.prev, (x) => x.waste) };
    const days = R.reduce((a, p) => a + daysIn(p), 0), daysY = YTD.reduce((a, p) => a + daysIn(p), 0), sr = pr.waste / pr.ore;
    /* inventory */
    const before = X.map((m) => m.p).filter((p) => p < R[0]);
    const inv = GROUPS.map(([g, l]) => { const o = D.open[g] || { q: 0, niq: 0, feq: 0, gq: 0 };
      const beg = o.q + sum(D, before, (x) => inG(x, g)) - sum(D, before, (x) => x.shipG[g]?.q || 0), inn = sum(D, R, (x) => inG(x, g)), out = sum(D, R, (x) => x.shipG[g]?.q || 0);
      const sg = R.reduce((a, p) => { const s = D.M(p).shipG[g]; if (s) { a.niq += s.niq; a.feq += s.feq; a.gq += s.gq; } return a; }, { niq: 0, feq: 0, gq: 0 });
      return { g, l, beg, inn, out, end: beg + inn - out, oNi: o.gq ? o.niq / o.gq : NaN, oFe: o.gq ? o.feq / o.gq : NaN, sNi: sg.gq ? sg.niq / sg.gq : NaN, sFe: sg.gq ? sg.feq / sg.gq : NaN }; })
      .filter((r) => r.g || r.beg || r.inn || r.out);
    const T = inv.reduce((a, r) => ({ beg: a.beg + r.beg, inn: a.inn + r.inn, out: a.out + r.out, end: a.end + r.end }), { beg: 0, inn: 0, out: 0, end: 0 });
    const now = today(), in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const due = DB.live("nomination").filter((n) => n.state !== "completed" && n.eta && String(n.eta).slice(0, 10) >= now && String(n.eta).slice(0, 10) <= in30).sort((a, b) => String(a.eta).localeCompare(String(b.eta)));
    const dueQ = due.reduce((a, n) => a + num(n.stowage_plan_wmt || n.max_intake_mt), 0), nextQ = due.length ? num(due[0].stowage_plan_wmt || due[0].max_intake_mt) : 0;
    const shipY = sum(D, YTD, (x) => x.ship), shipNR = sum(D, R, (x) => x.shipN);
    /* fuel */
    const fu = { dl: sum(D, R, (x) => x.dl), mine: sum(D, R, (x) => x.mine), marine: sum(D, R, (x) => x.marine) }, fuY = { dl: sum(D, YTD, (x) => x.dl), mine: sum(D, YTD, (x) => x.mine), marine: sum(D, YTD, (x) => x.marine) };
    const balEnd = D.M(F.end).bal ?? 0, endDate = F.end === now.slice(0, 7) ? now : lastDay(F.end);
    let i30 = 0; for (let k = 0; k < 30; k++) { const d = new Date(endDate + "T00:00:00"); d.setDate(d.getDate() - k); const s = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; i30 += D.daily[s] || 0; }
    const cover = i30 > 0 ? balEnd / (i30 / 30) : NaN, own = sum(D, R, (x) => x.own), ownY = sum(D, YTD, (x) => x.own), rate = own > 0 ? fu.mine / own : NaN, rateY = ownY > 0 ? fuY.mine / ownY : NaN;
    /* safety */
    const sa = { mh: sum(D, R, (x) => x.mh), lti: sum(D, R, (x) => x.lti), mtc: sum(D, R, (x) => x.mtc), fac: sum(D, R, (x) => x.fac), nm: sum(D, R, (x) => x.nm), pd: sum(D, R, (x) => x.pd) };
    const saY = { mh: sum(D, YTD, (x) => x.mh), lti: sum(D, YTD, (x) => x.lti) }, hasSafety = X.some((m) => D.M(m.p).safety);
    const lastLti = X.map((m) => m.p).filter((p) => p <= F.end).map((p) => D.M(p).lastLti).filter(Boolean).sort().pop();
    const dwl = lastLti ? Math.floor((new Date(endDate) - new Date(lastLti)) / 864e5) : NaN, ltifr = saY.mh > 0 ? (saY.lti * 1e6) / saY.mh : NaN;

    /* insights, ranked: red first */
    const mined = sum(D, X.map((m) => m.p).filter((p) => p <= F.end), (x) => x.ore), shippedTo = sum(D, X.map((m) => m.p).filter((p) => p <= F.end), (x) => x.ship), openQ = Object.values(D.open).reduce((a, o) => a + o.q, 0);
    if (shippedTo > openQ + mined) insights.push(["red", "Shipped exceeds available ore", `${n0(shippedTo)} WMT shipped vs ${n0(mined)} WMT mined${openQ ? ` + ${n0(openQ)} WMT opening stock` : ""} in ${F.Y} to date, a ${n0(shippedTo - openQ - mined)} WMT gap. ${D.hasOpen ? "Check production and shipment entries." : "Enter the opening ore stock so inventory balances."}`]);
    if (nextQ > 0 && T.end < nextQ) insights.push(["red", "Stock is below the next vessel", `Ending stock ${n0(T.end)} WMT vs ${n0(nextQ)} WMT for ${due[0].shipment_no || "the next vessel"} (ETA ${String(due[0].eta).slice(0, 10)}).`]);
    if (sa.lti > 0) insights.push(["red", `${sa.lti} lost time injur${sa.lti > 1 ? "ies" : "y"} in ${F.label}`, `LTIFR year to date ${n2(ltifr)} per million man-hours.`]);
    if (isFinite(cover) && cover < 15) insights.push(["red", `Fuel cover is ${n1(cover)} days`, `Balance ${n0(balEnd)} L at the last 30 days' average issue of ${n0(i30 / 30)} L/day. Arrange a delivery.`]);
    const pOre = planOf(D, R, "Ore mined (WMT)"); if (pOre > 0 && pr.ore < 0.85 * pOre) insights.push(["amber", "Ore mined is below plan", `${n0(pr.ore)} WMT vs plan ${n0(pOre)} WMT (${Math.round((pr.ore / pOre) * 100)}%).`]);
    const lowSr = R.filter((p) => { const x = D.M(p); return x.ore > 10000 && x.waste / x.ore < 0.15; }); if (lowSr.length) { const x = D.M(lowSr[0]); insights.push(["amber", `Stripping ratio ${n2(x.waste / x.ore)} in ${MONL[+lowSr[0].slice(5) - 1]}`, `${n0(x.waste)} WMT waste vs ${n0(x.ore)} WMT ore. Confirm the waste tonnage with MPD.`]); }
    const odd = X.map((m) => m.p).filter((p) => p <= F.end).filter((p) => { const x = D.M(p), r = x.mine / x.own; return x.mine > 20000 && (x.own === 0 || r > 1.6 * rateY); });
    if (odd.length) { const x = D.M(odd[0]); insights.push(["amber", `${MONL[+odd[0].slice(5) - 1]} production looks incomplete`, `${n0(x.own)} in-house WMT moved while ${n0(x.mine)} L of mine fuel was issued (${x.own ? n2(x.mine / x.own) : "–"} L/WMT vs ${n2(rateY)} year average).`]); }
    if (D.noSail) insights.push(["amber", `${D.noSail} shipment(s) without a sail date`, "They have no draft survey dates either, so they count in the month they were completed. Enter the sail dates in Completed Shipments."]);
    if (fu.mine + fu.marine > 0) insights.push(["gray", `Marine fuel is ${Math.round((fu.marine / (fu.mine + fu.marine)) * 100)}% of issues`, `${n0(fu.marine)} L to sea crafts in ${F.label}; the mine rate excluding marine is ${n2(rate)} L per in-house WMT.`]);
    /* data gaps */
    const fuelNoProd = X.map((m) => m.p).filter((p) => p <= F.end && D.M(p).mine > 20000 && !D.M(p).prodRows);
    if (fuelNoProd.length) gaps.push(`no production for ${fuelNoProd.map((p) => MON[+p.slice(5) - 1]).join(", ")}`);
    if (D.noSail) gaps.push(`sail dates missing on ${D.noSail} shipment(s)`);
    if (!D.hasOpen) gaps.push(`no ${F.Y} opening ore stock`);
    if (BASELINE && +F.Y >= new Date().getFullYear() + (new Date().getMonth() >= 6 ? 1 : 0)) gaps.push(`no ${F.Y} plan yet (Planning → Operations Plan)`);
    if (!hasSafety) gaps.push("no Safety reports");
    const rank = { red: 0, amber: 1, gray: 2 }; insights.sort((a, b) => rank[a[0]] - rank[b[0]]);

    const gp = (mod, extra) => () => { for (const [k, v] of Object.entries(extra || {})) localStorage.setItem(k, v); go(mod); };
    const sel = (v, items, fn) => h("select", { onchange: (e) => fn(e.target.value) }, items.map(([k, l]) => h("option", { value: k, selected: String(k) === String(v) }, l)));
    const segB = (v, items, fn) => h("div", { class: "seg" }, items.map(([k, l]) => h("button", { class: k === v ? "on" : "", onclick: () => fn(k) }, l)));
    const years = [...new Set([+F.Y, new Date().getFullYear(), ...DB.live("mpd_production").map((r) => +String(r.period).slice(0, 4)).filter((y) => y > 2000)])].sort();
    const fbar = h("div", { class: "fbar" },
      h("label", {}, h("span", {}, "Year"), sel(F.Y, years.map((y) => [y, y]), (y) => { localStorage.setItem("cpcdin_year", y); dispatchEvent(new CustomEvent("cpc:year", { detail: String(y) })); })),
      h("label", {}, h("span", {}, "Period"), segB(F.kind, [["month", "Month"], ["quarter", "Quarter"], ["ytd", "Year to Date"], ["year", "Full Year"]], (k) => { SP("kind", k); draw(); })),
      F.kind === "quarter" ? h("label", {}, h("span", {}, "Quarter"), sel(F.q, [[1, "Q1"], [2, "Q2"], [3, "Q3"], [4, "Q4"]], (v) => { SP("q", v); draw(); }))
        : F.kind === "year" ? "" : h("label", {}, h("span", {}, F.kind === "ytd" ? "Up to" : "Month"), sel(F.month, MONL.map((l, i) => [`${F.Y}-${pad(i + 1)}`, l]), (v) => { SP("month", v); draw(); })),
      h("label", {}, h("span", {}, "Compare With"), segB(F.cmp, [["plan", "Plan"], ["prev", "Previous Period"], ["ly", "Same Period Last Year"]], (k) => { SP("cmp", k); draw(); })));
    const head = h("div", { class: "xbar" }, h("div", { class: "muted small" }, `Century Peak Corporation · Dinagat Operations · ${F.label} · Data as of ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`),
      h("button", { class: "btn", onclick: (e) => pdf(e.currentTarget) }, "Monthly Executive Report (PDF)"));

    const s1 = canView("production") && xsec(1, "Production", `${F.label} · ore and waste moved from the pit${BASELINE ? " · baseline year, no plan" : ", against the MPE plan"}`, "Material Movement", gp("production", { cpcdin_mm_mod: "dash" }),
      h("div", { class: "xcards" },
        xcard({ label: "Ore Mined", value: n0(pr.ore), unit: "WMT", sub: ytdTxt ? `YTD ${n0(prY.ore)} WMT` : `Previous ${n0(prP.ore)} WMT`, chip: cmpOf(pr.ore, prP.ore, "Ore mined (WMT)"), go: gp("production", { cpcdin_mm_mod: "dash" }) }),
        xcard({ label: "Waste", value: n0(pr.waste), unit: "WMT", sub: ytdTxt ? `YTD ${n0(prY.waste)} WMT` : `Previous ${n0(prP.waste)} WMT`, chip: cmpOf(pr.waste, prP.waste, "Waste (WMT)") }),
        xcard({ label: "Stripping Ratio", value: n2(sr), unit: ": 1", sub: `YTD ${n2(prY.waste / prY.ore)} : 1`, chip: pr.ore > 0 && (sr < 0.15 || sr > 1.5) ? chip("Check", "amber") : "" }),
        xcard({ label: "Ore per Day", value: n0(pr.ore / days), unit: "WMT", sub: `YTD avg ${n0(prY.ore / daysY)} WMT/day`, chip: F.cmp === "plan" ? "" : vsPrev(pr.ore / days, prP.ore / Math.max(1, F.prev.reduce((a, p) => a + daysIn(p), 0)), F.cmp === "ly" ? "last year" : "previous") })),
      h("div", { class: "cgrid" },
        panelT(`Ore and Waste by Month, ${F.Y}`, BASELINE ? "WMT per month · baseline year · click a month to select it" : "WMT per month against the MPE plan · click a month to select it", "",
          bars(X, [{ name: "Ore", color: C[0], get: (m) => D.M(m.p).ore }, { name: "Waste", color: C[1], get: (m) => D.M(m.p).waste }, { name: "Ore plan", color: "#9AA8B8", get: (m) => D.M(m.p).plan["Ore mined (WMT)"] || 0 }], "WMT", n0, null, opt),
          legend([[C[0], "Ore"], [C[1], "Waste"], ["#9AA8B8", "Ore plan (MPE)"]])),
        panelT(`Stripping Ratio by Month, ${F.Y}`, "Waste ÷ ore · blank where no ore was mined", "", lines(X, [{ name: "Ratio", color: C[2], get: (m) => { const x = D.M(m.p); return x.ore > 0 ? x.waste / x.ore : NaN; } }], "", n2, opt))));

    const g2 = (x) => (isFinite(x) ? x.toFixed(2) : "–");
    const s2 = (canView("production") || canView("shipping")) && xsec(2, "Ore Inventory and Shipments", `${F.label} · stockyard balance by ore group (Material Classification register)`, "Shipments", gp("smd", { cpcdin_smd_mod: "done" }),
      h("div", { class: "xcards" },
        xcard({ label: "Beginning", value: D.hasOpen ? n0(T.beg) : "–", unit: D.hasOpen ? "WMT" : "", sub: D.hasOpen ? `Start of ${MON[+R[0].slice(5) - 1]}` : `Enter ${F.Y} opening stock (GEO)`, chip: D.hasOpen ? "" : chip("No data") }),
        xcard({ label: "In: Mined", value: n0(T.inn), unit: "WMT", sub: `YTD ${n0(prY.ore)} WMT` }),
        xcard({ label: "Direct Barging", value: n0(sum(D, R, (x) => x.direct)), unit: "WMT", sub: `pit to LCT, not stockpiled · ${T.out > 0 ? Math.round((sum(D, R, (x) => x.direct) / T.out) * 100) : 0}% of shipped` }),
        xcard({ label: "Out: Shipped", value: n0(T.out), unit: "WMT", sub: `${shipNR} shipment(s) · YTD ${n0(shipY)} WMT`, chip: F.cmp === "plan" ? vsPlan(T.out, planOf(D, R, "Ore shipped (WMT)")) : vsPrev(T.out, sum(D, F.prev, (x) => x.ship), F.cmp === "ly" ? "last year" : "previous") }),
        xcard({ label: "Ending", value: D.hasOpen ? n0(T.end) : "–", unit: D.hasOpen ? "WMT" : "", sub: nextQ ? `Next vessel needs ${n0(nextQ)} WMT` : "No vessel due in 30 days", chip: D.hasOpen && nextQ ? (T.end >= nextQ ? chip("Covers next vessel", "green") : chip("Below next vessel", "red")) : D.hasOpen ? "" : chip("No data"), tone: D.hasOpen && nextQ && T.end < nextQ ? "bad" : "" }),
        xcard({ label: "Vessels Due, 30 Days", value: String(due.length), sub: due.length ? `${n0(dueQ)} WMT to load · next ETA ${String(due[0].eta).slice(0, 10)}` : "None nominated", go: gp("smd", { cpcdin_smd_mod: "entry" }) })),
      h("div", { class: "tbl" }, h("table", { class: "rep-t" },
        h("thead", {}, h("tr", {}, ["Ore group", "Beginning", "In (mined)", "Out (shipped)", "Ending", "Opening Ni / Fe %", "Shipped Ni / Fe %"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, inv.map((r) => h("tr", {}, h("td", {}, h("b", {}, r.l), h("div", { class: "muted small" }, DB.live("ore_classification").filter((c) => (c.material || "") === r.g && r.g).map((c) => c.class_name).join(" · "))),
          ...[D.hasOpen ? n0(r.beg) : "–", n0(r.inn), n0(r.out), D.hasOpen ? n0(r.end) : "–", isFinite(r.oNi) ? `${g2(r.oNi)} / ${g2(r.oFe)}` : "–", isFinite(r.sNi) ? `${g2(r.sNi)} / ${g2(r.sFe)}` : "–"].map((v) => h("td", { class: "r" }, v))))),
        h("tfoot", {}, h("tr", {}, ["Total", D.hasOpen ? n0(T.beg) : "–", n0(T.inn), n0(T.out), D.hasOpen ? n0(T.end) : "–", "", ""].map((v, i) => h("th", { class: i ? "r" : "" }, v)))))),
      h("p", { class: "muted small" }, "Not assigned: production entered as total ore without a limonite / marginal / saprolite split, and shipments without an ore class. Grades come from the opening stock assays and each shipment's final assay."),
      h("div", { class: "cgrid" },
        panelT(`Stock Movement by Month, ${F.Y}`, "WMT in (mined) and out (shipped, by draft survey date) per month", "", bars(X, [{ name: "In", color: C[0], get: (m) => D.M(m.p).ore }, { name: "Out", color: C[2], get: (m) => D.M(m.p).ship }], "WMT", n0, null, opt), legend([[C[0], "In: mined"], [C[2], "Out: shipped"]])),
        D.hasOpen ? panelT(`Ending Stock by Month, ${F.Y}`, "WMT at month end, all ore groups", "",
          lines(X, [{ name: "Ending", color: C[3], get: (m) => { if (m.p > now.slice(0, 7)) return NaN; const ps = X.map((x) => x.p).filter((p) => p <= m.p); return openQ + sum(D, ps, (x) => x.ore) - sum(D, ps, (x) => x.ship); } }], "WMT", n0, opt))
          : h("div", { class: "xempty" }, `Ending stock by month appears once the ${F.Y} opening ore stock is entered (Master Data → GEO → Opening Ore Stock).`)));

    const s3 = canView("supply") && xsec(3, "Fuel", `${F.label} · diesel, one site pool · FIFO cost in the Fuel module`, "Fuel", gp("scm", { cpcdin_scm_mod: "fuel" }),
      h("div", { class: "xcards" },
        xcard({ label: "Delivered", value: n0(fu.dl), unit: "L", sub: ytdTxt ? `YTD ${n0(fuY.dl)} L` : "", chip: F.cmp === "plan" ? "" : vsPrev(fu.dl, sum(D, F.prev, (x) => x.dl), F.cmp === "ly" ? "last year" : "previous") }),
        xcard({ label: "Issued", value: n0(fu.mine + fu.marine), unit: "L", sub: `Mine ${n0(fu.mine)} · Marine ${n0(fu.marine)}` }),
        xcard({ label: "Balance", value: n0(balEnd), unit: "L", sub: `End of ${F.end === now.slice(0, 7) ? "today" : MONL[+F.end.slice(5) - 1]}` }),
        xcard({ label: "Days of Cover", value: n1(cover), unit: "days", sub: `Last 30 days avg ${n0(i30 / 30)} L/day`, chip: isFinite(cover) ? chip(cover < 15 ? "Low" : "OK", cover < 15 ? "red" : "green") : "", tone: cover < 15 ? "bad" : "" }),
        xcard({ label: "Mine Fuel Rate", value: n2(rate), unit: "L/WMT", sub: `YTD ${n2(rateY)} · in-house fuel ÷ in-house WMT · excludes marine and contractors`, chip: isFinite(rate) && isFinite(rateY) ? chip(`${rate >= rateY ? "+" : "−"}${Math.abs(Math.round(((rate - rateY) / rateY) * 100))}% vs avg`, rate > rateY * 1.15 ? "amber" : "green") : "" })),
      h("div", { class: "cgrid" },
        panelT(`Fuel In vs Out by Month, ${F.Y}`, "Litres · left column In (delivered, borrowed), right column Out (mine, marine, others)", "", bars(X, [{ name: "Delivered", stack: "In", color: C[0], get: (m) => D.M(m.p).dl }, { name: "Borrowed", stack: "In", color: C[3], get: (m) => D.M(m.p).brw },
            { name: "Mine", stack: "Out", color: C[1], get: (m) => D.M(m.p).mine }, { name: "Marine", stack: "Out", color: C[2], get: (m) => D.M(m.p).marine }, { name: "Others", stack: "Out", color: C[4], get: (m) => D.M(m.p).oth }], "L", n0, null, { ...opt, colLabels: true }),
          legend([[C[0], "In: Delivered"], [C[3], "In: Borrowed"], [C[1], "Out: Mine"], [C[2], "Out: Marine"], [C[4], "Out: Others (external issuance, returned)"]])),
        panelT(`Closing Balance by Month, ${F.Y}`, "Litres at month end", "", lines(X, [{ name: "Balance", color: C[3], get: (m) => (m.p <= now.slice(0, 7) ? D.M(m.p).bal ?? NaN : NaN) }], "L", n0, opt))));

    const s4 = xsec(4, "Safety", `${F.label} · reported monthly by the Safety department (MGB/DOLE basis)`, "Safety Report", canView("manpower") ? gp("manpower", { cpcdin_mp_mod2: "safety" }) : null,
      h("div", { class: "xcards" },
        xcard({ label: "Man-hours", value: hasSafety ? n0(sa.mh) : "–", sub: hasSafety ? `YTD ${n0(saY.mh)}` : "No report yet", chip: hasSafety ? "" : chip("No data") }),
        xcard({ label: "Days Without LTI", value: isFinite(dwl) ? n0(dwl) : "–", sub: lastLti ? `Since ${lastLti}` : "No LTI date reported" }),
        xcard({ label: "Lost Time Injury", value: hasSafety ? n0(sa.lti) : "–", sub: `YTD ${n0(saY.lti)}`, tone: sa.lti > 0 ? "bad" : "", chip: sa.lti > 0 ? chip("LTI", "red") : "" }),
        xcard({ label: "Medical Treatment", value: hasSafety ? n0(sa.mtc) : "–" }),
        xcard({ label: "First Aid", value: hasSafety ? n0(sa.fac) : "–" }),
        xcard({ label: "Near Miss", value: hasSafety ? n0(sa.nm) : "–" }),
        xcard({ label: "Property Damage", value: hasSafety ? n0(sa.pd) : "–" }),
        xcard({ label: "LTIFR", value: n2(ltifr), sub: "per 1,000,000 man-hours, YTD" })),
      hasSafety ? h("div", { class: "cgrid" },
        panelT(`Man-hours by Month, ${F.Y}`, "Hours worked, all personnel", "", bars(X, [{ name: "Man-hours", color: C[0], get: (m) => D.M(m.p).mh }], "h", n0, null, opt)),
        panelT(`Incidents by Month, ${F.Y}`, "Counts per month", "", bars(X, [{ name: "LTI", color: C[2], get: (m) => D.M(m.p).lti }, { name: "Medical", color: C[1], get: (m) => D.M(m.p).mtc }, { name: "First aid", color: C[0], get: (m) => D.M(m.p).fac }, { name: "Near miss", color: C[3], get: (m) => D.M(m.p).nm }], "", n0, null, opt),
          legend([[C[2], "LTI"], [C[1], "Medical treatment"], [C[0], "First aid"], [C[3], "Near miss"]])))
        : h("div", { class: "xempty" }, "Charts appear once Safety enters the monthly report (Manpower → Safety Report)."));

    const insP = h("div", { class: "cpanel" }, h("div", { class: "ctitle" }, "Insights"), h("div", { class: "csub" }, "Ranked by importance · generated from the figures below"),
      insights.length ? h("ul", { class: "xins" }, insights.slice(0, 5).map(([t, ti, b]) => h("li", {}, chip({ red: "Action", amber: "Check", gray: "Note" }[t], t), h("div", {}, h("b", {}, ti), h("div", { class: "muted small" }, b))))) : h("p", { class: "muted small" }, "Nothing needs attention for this period."));
    body.replaceChildren(head, gaps.length ? h("div", { class: "xgaps", role: "status" }, h("b", {}, "Data gaps "), gaps.join(" · ") + ".") : "", fbar, insP, s1 || "", s2 || "", s3 || "", s4,
      h("p", { class: "muted small xfoot" }, "WMT only. Ore = limonite + marginal + saprolite, corrected to the draft-survey truck factor where set (Planning → Baseline); waste includes topsoil. Shipments count in the months they were loaded (draft survey dates). Stripping ratio = waste ÷ ore. Days of cover = balance ÷ average daily issue of the last 30 days. Fuel is in-house consumption only: contractors buy their own fuel, so the mine fuel rate = mine litres ÷ in-house WMT moved, excluding sea crafts. LTIFR = LTI × 1,000,000 ÷ man-hours. Status: green ≥ 95% of plan, amber 85–95%, red below 85%."));

    /* one-page PDF */
    async function pdf(b) {
      b.disabled = true;
      try {
        const J = await jspdf(), doc = new J({ unit: "mm", format: "a4" }), W = doc.internal.pageSize.getWidth();
        doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.text("CENTURY PEAK CORPORATION", W / 2, 13, { align: "center" });
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text("Dinagat Operations · Loreto, Dinagat Islands", W / 2, 18, { align: "center" });
        doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("MONTHLY EXECUTIVE REPORT", W / 2, 25, { align: "center" });
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(`${F.label} · compared with ${{ plan: "plan", prev: "previous period", ly: "same period last year" }[F.cmp]}`, W / 2, 30, { align: "center" });
        const st = { theme: "grid", styles: { fontSize: 8, cellPadding: 1.3, textColor: [38, 52, 69], lineColor: [205, 212, 222], lineWidth: 0.1 }, headStyles: { fillColor: [16, 36, 58], textColor: 255 }, columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } }, margin: { left: 12, right: 12 } };
        const pl = (k) => { const v = planOf(D, R, k); return v ? n0(v) : "–"; };
        const rows = [
          ["Production", "", "", ""], ["Ore mined (WMT)", n0(pr.ore), n0(prY.ore), pl("Ore mined (WMT)")], ["Waste (WMT)", n0(pr.waste), n0(prY.waste), pl("Waste (WMT)")], ["Stripping ratio", n2(sr), n2(prY.waste / prY.ore), "–"], ["Ore per day (WMT)", n0(pr.ore / days), n0(prY.ore / daysY), "–"],
          ["Ore inventory and shipments", "", "", ""], ["Beginning stock (WMT)", D.hasOpen ? n0(T.beg) : "–", "", ""], ["In: mined (WMT)", n0(T.inn), n0(prY.ore), ""], ["Out: shipped (WMT)", n0(T.out), n0(shipY), pl("Ore shipped (WMT)")], ["Ending stock (WMT)", D.hasOpen ? n0(T.end) : "–", "", ""], ["Vessels due in 30 days", String(due.length), "", due.length ? `${n0(dueQ)} WMT` : ""],
          ["Fuel", "", "", ""], ["Delivered (L)", n0(fu.dl), n0(fuY.dl), ""], ["Issued: mine / marine (L)", `${n0(fu.mine)} / ${n0(fu.marine)}`, `${n0(fuY.mine)} / ${n0(fuY.marine)}`, ""], ["Balance (L)", n0(balEnd), "", ""], ["Days of cover", n1(cover), "", ""], ["Mine fuel rate (L / in-house WMT)", n2(rate), n2(rateY), ""],
          ["Safety", "", "", ""], ["Man-hours", hasSafety ? n0(sa.mh) : "–", hasSafety ? n0(saY.mh) : "–", ""], ["LTI / medical / first aid", hasSafety ? `${sa.lti} / ${sa.mtc} / ${sa.fac}` : "–", hasSafety ? String(saY.lti) : "–", ""], ["Near miss / property damage", hasSafety ? `${sa.nm} / ${sa.pd}` : "–", "", ""], ["Days without LTI", isFinite(dwl) ? n0(dwl) : "–", "", ""], ["LTIFR (per 1,000,000 man-hours)", "", n2(ltifr), ""]];
        doc.autoTable({ ...st, startY: 35, head: [["KPI", F.label, ytdTxt ? "Year to date" : "—", "Plan / note"]], body: rows,
          didParseCell: (d) => { if (d.section === "body" && d.row.raw[1] === "" && d.row.raw[2] === "" && d.row.raw[3] === "") { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [231, 236, 242]; } } });
        let y = doc.lastAutoTable.finalY + 7; doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text("Insights", 12, y); y += 5; doc.setFontSize(8.5);
        for (const [t, ti, bb] of insights.slice(0, 5)) { doc.setFont("helvetica", "bold"); const L1 = doc.splitTextToSize(`${{ red: "ACTION", amber: "CHECK", gray: "NOTE" }[t]} – ${ti}`, W - 24); doc.text(L1, 12, y); y += L1.length * 4;
          doc.setFont("helvetica", "normal"); const L2 = doc.splitTextToSize(bb, W - 28); doc.text(L2, 16, y); y += L2.length * 4 + 2; }
        if (gaps.length) { y += 2; doc.setFontSize(7.5); doc.setTextColor(120); doc.text(doc.splitTextToSize("Data gaps: " + gaps.join("; ") + ".", W - 24), 12, y); doc.setTextColor(38, 52, 69); }
        const H = doc.internal.pageSize.getHeight(); doc.setFontSize(8); ["Prepared by:", "Noted by:", "Approved by:"].forEach((s, i) => { const x = 12 + i * ((W - 24) / 3); doc.text(s, x, H - 30); doc.line(x, H - 18, x + (W - 24) / 3 - 10, H - 18); });
        doc.setFontSize(7); doc.setTextColor(120); doc.text(`CPC-DIN · generated ${new Date().toLocaleString("en-GB")}`, 12, H - 7);
        doc.save(`Executive_Report_${F.label.replace(/[^A-Za-z0-9]+/g, "_")}.pdf`);
      } catch (e) { toast(e.message, true); } finally { b.disabled = false; }
    }
  };
  root.append(body); draw(); onYear(root, draw);
  DB.subscribe((t) => { if (root.isConnected && ["mpd_production", "nomination", "fuel_txn", "safety_monthly", "plan_target", "ore_stock_open"].includes(t)) draw(); });
}
