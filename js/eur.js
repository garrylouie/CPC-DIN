import { dashOnly, entryOnly } from "./access.js";
// Equipment page: Dashboard (availability and utilization KPIs) and EUR (equipment utilization report, with the gaps still to record).
import * as DB from "./db.js";
import { h, card, btn } from "./ui.js";
import { listView } from "./list.js";
import { reportsPage } from "./reports.js";
import { formSheet } from "./forms.js";
import { span, shiftSpan, fmtT, fmtD, ODO_T, isFlex } from "./rules.js";
import { today, n0, n2, cap, isNum } from "./util.js";
import { C, bars, lines, panel, panelT, seg, legend, kpiCards, section, yearNow, onYear, monthRange, monthLabel, pickbar } from "./prodcharts.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
/** units read by odometer (km); the rest by hour meter (SMR) */
export const ODO = ODO_T;
const unit = (id) => DB.get("equipment_unit", id), catOf = (r) => DB.get("eur_activity", r.activity_id)?.category || "Operating";
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const pct = (a, b) => (b > 0 ? (a / b) * 100 : NaN), p0 = (x) => (isFinite(x) ? Math.round(x) + "%" : "–");

/** time not covered inside each shift a unit worked, and meter readings that jump between entries. */
export function gaps() {
  const out = [], by = {};
  for (const r of DB.live("eur")) { if (r.source) continue; const s = span(r); if (s && r.unit_id) (by[r.unit_id] ||= []).push({ r, s: s[0], e: s[1] }); }
  for (const [uid, L] of Object.entries(by)) {
    L.sort((a, b) => a.s - b.s);
    const before = (t) => [...L].reverse().find((x) => x.e <= t), after = (t) => L.find((x) => x.s >= t), segs = [];
    const groups = {}; for (const x of L) (groups[x.r.eur_date + "|" + x.r.shift_id] ||= x.r);
    for (const g of Object.values(groups)) {
      if (isFlex(g.shift_id)) continue;       // Flexible shift: no fixed hours to cover
      const W = shiftSpan(g.eur_date, g.shift_id); if (!W) continue;
      let t = W[0];
      for (const x of L) { if (x.e <= t || x.s >= W[1]) continue; if (x.s > t) segs.push([t, x.s, g]); t = Math.max(t, x.e); }
      if (t < W[1]) segs.push([t, W[1], g]);
    }
    for (const [a, b, g] of segs) { const p = before(a), n = after(b);
      out.push({ unit_id: uid, eur_date: g.eur_date, shift_id: g.shift_id, from: a, to: b, smrFrom: p?.r.smr_end, smrTo: n?.r.smr_start, location: (p || n)?.r.location, why: "Time not recorded" }); }
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i]; if (!(isNum(a.r.smr_end) && isNum(b.r.smr_start) && +b.r.smr_start > +a.r.smr_end)) continue;
      if (segs.some(([x, y]) => x >= a.e && y <= b.s)) continue;     // already listed as a time gap
      const jump = n2(b.r.smr_start - a.r.smr_end);
      if (b.s > a.e) out.push({ unit_id: uid, eur_date: b.r.eur_date, shift_id: b.r.shift_id, from: a.e, to: b.s, smrFrom: a.r.smr_end, smrTo: b.r.smr_start, location: a.r.location, why: `Meter moved ${jump} between entries` });
      else out.push({ unit_id: uid, eur_date: b.r.eur_date, shift_id: b.r.shift_id, from: a.e, to: b.s, smrFrom: a.r.smr_end, smrTo: b.r.smr_start, fix: b.r, why: `Meter jumps ${jump} with no time between: correct the readings` });
    }
  }
  return out.sort((x, y) => String(x.eur_date).localeCompare(String(y.eur_date)) || String(unit(x.unit_id)?.unit_no).localeCompare(String(unit(y.unit_id)?.unit_no)) || x.from - y.from);
}
const recordGap = (g) => g.fix ? formSheet("eur", g.fix, { title: "Correct the readings" }) :
  formSheet("eur", null, { title: "Record the gap", defaults: { eur_date: g.eur_date, shift_id: g.shift_id, unit_id: g.unit_id, location: g.location || "", time_start: fmtT(g.from), time_end: fmtT(g.to),
    smr_start: g.smrFrom ?? "", smr_end: g.smrTo ?? g.smrFrom ?? "" } });
function gapTable(G, limit = 200) {
  if (!G.length) return h("p", { class: "muted" }, "No gaps: every shift worked is fully recorded and the meter readings follow on.");
  return h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
    h("thead", {}, h("tr", {}, ["Date", "Shift", "Unit", "From", "To", "Hours", "SMR / OMR", "Gap", ""].map((x) => h("th", {}, x)))),
    h("tbody", {}, G.slice(0, limit).map((g) => h("tr", {}, h("td", {}, g.eur_date), h("td", {}, DB.get("shift_slot", g.shift_id)?.name || ""), h("td", {}, unit(g.unit_id)?.unit_no || ""),
      h("td", {}, fmtD(g.from) !== g.eur_date ? `${fmtD(g.from).slice(5)} ${fmtT(g.from)}` : fmtT(g.from)), h("td", {}, fmtT(g.to)), h("td", { class: "r" }, n2(Math.max(0, g.to - g.from) / 3600e3)),
      h("td", { class: "r" }, `${g.smrFrom ?? "?"} → ${g.smrTo ?? "?"}`), h("td", {}, g.why), h("td", {}, btn(g.fix ? "Edit" : "Record", () => recordGap(g), "small")))))),
    G.length > limit ? h("p", { class: "muted small" }, `Showing ${limit} of ${G.length}.`) : "");
}

/** EUR entry: rows for a date (blank = all), the gaps to record on top */
function eurTab(root) {
  const date = h("input", { type: "date", value: pref("eur_date", today()), onchange: () => { setPref("eur_date", date.value); draw(); } });
  const gapBox = h("div", {}), box = h("div", {});
  const draw = () => {
    const d = date.value, G = gaps().filter((g) => !d || g.eur_date === d);
    gapBox.replaceChildren(card(`Gaps to record${G.length ? ` (${G.length})` : ""}`, gapTable(G)));
    box.replaceChildren(listView("eur", { rows: () => DB.live("eur").filter((r) => !d || r.eur_date === d),
      sort: (a, b) => String(a.eur_date).localeCompare(String(b.eur_date)) || String(unit(a.unit_id)?.unit_no).localeCompare(String(unit(b.unit_id)?.unit_no)) || (span(a)?.[0] || 0) - (span(b)?.[0] || 0),
      defaults: () => ({ eur_date: d || today() }), next: true, colFilter: true, form: { keep: ["eur_date", "shift_id", "unit_id", "location"] },
      imp: { note: "One row per unit and activity period. Times as hh:mm; a night shift's hours after midnight stay on the shift's date." } }));
  };
  root.append(card("Equipment utilization report (EUR)", h("div", { class: "bar" }, h("label", { class: "row" }, "Date ", date), btn("All dates", () => { date.value = ""; setPref("eur_date", ""); draw(); })),
    h("p", { class: "muted small" }, "Record every period of each shift with its activity. Times and SMR / OMR readings must follow on: no going back, no overlaps. Time left out of a shift, or a meter that moved between entries, shows under Gaps to record."), gapBox, box));
  draw();
  DB.subscribe((t) => { if (root.isConnected && ["eur", "eur_activity", "shift_slot"].includes(t)) { const g = gaps().filter((x) => !date.value || x.eur_date === date.value);
    gapBox.replaceChildren(card(`Gaps to record${g.length ? ` (${g.length})` : ""}`, gapTable(g))); } });
}

/** KPI figures for a set of EUR rows */
function agg(rows) {
  const z = () => ({ T: 0, Operating: 0, Standby: 0, Delay: 0, Down: 0, smr: 0, km: 0, opMeter: 0, days: new Set(), units: new Set() });
  const all = z(), byUnit = {}, byType = {}, byDay = {}, byAct = {};
  for (const r of rows) {
    const c = catOf(r), u = unit(r.unit_id), ty = u?.equip_type || "other", odo = ODO.has(ty), hrs = isNum(r.actual_hours) && +r.actual_hours > 0 ? +r.actual_hours : !odo && isNum(r.smr_total) ? +r.smr_total : 0;
    for (const o of [all, byUnit[r.unit_id] ||= z(), byType[ty] ||= z(), byDay[r.eur_date] ||= z()]) {
      o.T += hrs; o[c] += hrs; o.days.add(r.eur_date); o.units.add(r.unit_id);
      if (odo) { if (isNum(r.km_run)) o.km += +r.km_run; } else if (isNum(r.smr_total)) { o.smr += +r.smr_total; if (c === "Operating") o.opMeter += hrs; }
    }
    const a = byAct[r.activity_id] ||= { hrs: 0, units: new Set() }; a.hrs += hrs; a.units.add(r.unit_id);
  }
  return { all, byUnit, byType, byDay, byAct };
}
const MA = (o) => pct(o.T - o.Down, o.T), UA = (o) => pct(o.Operating, o.T - o.Down), EU = (o) => pct(o.Operating, o.T);

/** planning assumptions for the 2026 data: [planned operating h/day, standby h/day]; breakdown = planned - (operating + standby) */
export const PLAN = { excavator: [20, 4], grader: [12, 2], road_compactor: [12, 2], loader: [12, 2], water_truck: [22, 2], service_vehicle: [10, 2] };
export const LOW = 0.5;                              // a unit averaging under half its planned hours has its standby counted as breakdown
const HIDE = new Set(["dump_truck"]);
export const SEASON = ["03", "10"];                 // operating season: March to October                // dump trucks: measured from haul trips, not on this dashboard
const hrsOf = (r, odo) => (isNum(r.actual_hours) && +r.actual_hours > 0 ? +r.actual_hours : !odo && isNum(r.smr_total) ? +r.smr_total : 0);

/** per-unit figures. Planned types: every calendar day in the range counts (planned h/day each); a day with no EUR hours is breakdown.
 *  Low use is judged on the days the unit reported: under LOW x planned h a day, its standby counts as breakdown. */
export const isLongDown = (u) => /long\s*down/i.test(u?.status || "");
export function unitKpis(rows, from, to, onlyType) {
  const U = {};
  for (const r of rows) { const u = unit(r.unit_id), ty = u?.equip_type || "other", odo = ODO.has(ty), x = hrsOf(r, odo);
    const o = U[r.unit_id] ||= { ty, odo, days: {}, smr: 0, km: 0 }, d = o.days[r.eur_date] ||= { T: 0, op: 0 };
    d.T += x; if (catOf(r) === "Operating") d.op += x;
    if (odo) { if (isNum(r.km_run)) o.km += +r.km_run; } else if (isNum(r.smr_total)) o.smr += +r.smr_total; }
  // long-down units of the planned types count even with no EUR: every calendar day is breakdown
  for (const u of DB.live("equipment_unit")) if (u.active !== false && PLAN[u.equip_type] && isLongDown(u) && !U[u.id] && (!onlyType || u.equip_type === onlyType)) U[u.id] = { ty: u.equip_type, odo: ODO.has(u.equip_type), days: {}, smr: 0, km: 0 };
  for (const [id, o] of Object.entries(U)) o.ld = isLongDown(unit(id));
  const ds = rows.map((r) => r.eur_date).sort(), a = from || ds[0], b = to || ds.at(-1), CAL = [];
  for (let d = a; d && d <= b; d = addDays(d, 1)) CAL.push(d);
  for (const o of Object.values(U)) {
    const D = Object.values(o.days).filter((d) => d.T > 0), P = PLAN[o.ty];
    o.n = D.length; o.T = D.reduce((s, d) => s + d.T, 0); o.op = D.reduce((s, d) => s + d.op, 0);
    if (!P) continue;
    const [p, sb] = P; o.low = o.n === 0 || D.reduce((s, d) => s + Math.min(d.op, p), 0) / o.n < LOW * p;
    o.cal = CAL.length; o.plan = 0; o.opc = 0; o.stby = 0; o.bd = 0; o.miss = 0; o.months = {};
    for (const d of CAL) { const x = o.days[d], opc = x && x.T > 0 ? Math.min(x.op, p) : 0, st = x && x.T > 0 && !o.low ? Math.min(sb, p - opc) : 0, bd = p - opc - st;
      if (!(x && x.T > 0)) o.miss++;
      const m = o.months[d.slice(0, 7)] ||= { plan: 0, opc: 0, stby: 0, bd: 0 };
      for (const t of [o, m]) { t.plan += p; t.opc += opc; t.stby += st; t.bd += bd; } }
  }
  return U;
}
const sum = (L, k) => L.reduce((s, o) => s + (o[k] || 0), 0);
const kp = (o) => ({ MA: pct(o.plan - o.bd, o.plan), UA: pct(o.opc, o.opc + o.stby), EU: o.plan != null ? pct(o.opc, o.plan) : pct(o.op, o.T) });
const tot = (L, ty) => { const o = { ty, odo: ODO.has(ty), units: L.length, n: sum(L, "n"), T: sum(L, "T"), op: sum(L, "op"), smr: sum(L, "smr"), km: sum(L, "km"), low: L.filter((x) => x.low).length, ld: L.filter((x) => x.ld).length };
  if (PLAN[ty]) { Object.assign(o, { cal: L[0]?.cal || 0, plan: sum(L, "plan"), opc: sum(L, "opc"), stby: sum(L, "stby"), bd: sum(L, "bd"), miss: sum(L, "miss"), months: {} });
    for (const x of L) for (const [k, m] of Object.entries(x.months || {})) { const t = o.months[k] ||= { plan: 0, opc: 0, stby: 0, bd: 0 }; for (const f of ["plan", "opc", "stby", "bd"]) t[f] += m[f]; } }
  return o; };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], mlab = (k) => `${MON[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`;

function dashboard(root) {
  const last = DB.live("eur").reduce((m, r) => (r.eur_date > m ? r.eur_date : m), "") || today(), t = last < today() ? last : today();
  const Y0 = yearNow(), season = (y) => [`${y}-${SEASON[0]}-01`, `${y}-${SEASON[1]}-31`];
  const from = h("input", { type: "date", value: pref("eurd_from", season(Y0)[0]) }), to = h("input", { type: "date", value: pref("eurd_to", season(Y0)[1]) });
  let pickM = "", view = pref("eurd_view", "EU");   // a month picked on a trend chart; the KPI shown on the type chart
  const setRange = (a, b) => { from.value = a; to.value = b; setPref("eurd_from", a); setPref("eurd_to", b); };
  onYear(root, (y) => { pickM = ""; setRange(...season(y)); draw(); });
  const tyOf = (r) => unit(r.unit_id)?.equip_type, types = () => [...new Set(DB.live("eur").map(tyOf).filter((x) => x && !HIDE.has(x)))].sort();
  const ty = h("select", {}), body = h("div", {});
  const fillTy = () => { const v = pref("eurd_type", ""); ty.replaceChildren(h("option", { value: "" }, "All types"), ...types().map((x) => h("option", { value: x, selected: x === v }, cap(x)))); };
  for (const [el, k] of [[from, "eurd_from"], [to, "eurd_to"], [ty, "eurd_type"]]) el.onchange = () => { setPref(k, el.value); draw(); };
  const td = (x, i, r0 = 0) => h("td", { class: i > r0 ? "r" : "" }, x);
  const draw = () => {
    const rows = DB.live("eur").filter((r) => !HIDE.has(tyOf(r)) && (!from.value || r.eur_date >= from.value) && (!to.value || r.eur_date <= to.value) && (!ty.value || tyOf(r) === ty.value));
    if (!rows.length) return body.replaceChildren(h("p", { class: "muted" }, "No EUR entries in this period. Record them under the EUR tab."));
    const U = unitKpis(rows, from.value, to.value, ty.value), byT = {};
    // monthly trend: always the whole operating season (March to October) of the year in view, whatever the date range
    const Y = (to.value || rows.map((r) => r.eur_date).sort().at(-1) || today()).slice(0, 4), s0 = `${Y}-${SEASON[0]}-01`, s1 = `${Y}-${SEASON[1]}-31`;
    const SU = unitKpis(DB.live("eur").filter((r) => !HIDE.has(tyOf(r)) && r.eur_date >= s0 && r.eur_date <= s1 && (!ty.value || tyOf(r) === ty.value)), s0, s1, ty.value);
    const seasonOf = (k) => tot(Object.values(SU).filter((x) => x.ty === k && (x.n || x.ld)), k).months || {};
    const SM = Array.from({ length: +SEASON[1] - +SEASON[0] + 1 }, (_, i) => `${Y}-${String(+SEASON[0] + i).padStart(2, "0")}`);
    for (const [id, o] of Object.entries(U)) if (o.n || o.ld) (byT[o.ty] ||= []).push([id, o]);
    const keys = Object.keys(byT).sort((a, b) => (PLAN[a] ? 0 : 1) - (PLAN[b] ? 0 : 1) || a.localeCompare(b));
    const meter = (o) => (o.odo ? (o.km ? n0(o.km) + " km" : "–") : o.smr ? n2(o.smr) + " h" : "–");
    const tcols = ["Equipment type", "Units", "Unit-days", "Planned h/day", "Planned h", "Operating h", "Standby h", "Breakdown h", "MA", "UA", "EU"];
    const trow = (k) => { const o = tot(byT[k].map((x) => x[1]), k), K = kp(o), P = PLAN[k];
      return [cap(k), o.units, n0(o.n), P ? `${P[0]} (+${P[1]} standby)` : "–", P ? n0(o.plan) : "–", n0(P ? o.opc : o.op), P ? n0(o.stby) : "–", P ? n0(o.bd) : "–", P ? p0(K.MA) : "–", P ? p0(K.UA) : "–", p0(K.EU)]; };
    const pickMonth = (k) => { if (pickM === k) { pickM = ""; setRange(...season(k.slice(0, 4))); } else { pickM = k; setRange(...monthRange(k)); } draw(); };
    const pickType = (k) => { ty.value = ty.value === k ? "" : k; setPref("eurd_type", ty.value); draw(); };
    const VK = { MA: (K) => K.MA, UA: (K) => K.UA, EU: (K) => K.EU }, TK = keys.filter((k) => PLAN[k] || view === "EU");
    const typeChart = panelT("KPIs by type", "Click a type to filter the page", seg([["MA", "MA"], ["UA", "UA"], ["EU", "EU"]], view, (v) => { view = v; setPref("eurd_view", v); draw(); }),
      bars(TK.map((k) => ({ label: cap(k).replace(/ /g, "\u00a0"), k, o: tot(byT[k].map((x) => x[1]), k) })), [{ name: view, color: C[0], get: (m) => VK[view](kp(m.o)) }], "%", (x) => p0(x), null, { onPick: (m) => pickType(m.k), isPicked: (m) => ty.value === m.k }));
    const typeTable = h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, tcols.map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, keys.map((k) => h("tr", {}, trow(k).map((x, i) => td(x, i)))))));
    const block = (k) => { const L = byT[k].sort((a, b) => String(unit(a[0])?.unit_no).localeCompare(String(unit(b[0])?.unit_no), undefined, { numeric: true })), o = tot(L.map((x) => x[1]), k), K = kp(o), P = PLAN[k];
      const sub = P ? `${o.units} unit(s) × ${n0(o.cal)} calendar days · planned ${P[0]} h/day, standby ${P[1]} h/day · ${n0(o.miss)} unit-days with no EUR hours counted as breakdown · ${o.low} low-use unit(s) · ${o.ld} long-down unit(s) (status in Master data → Equipment)` : `${o.units} unit(s) · no planning assumption yet: utilization = operating ÷ recorded hours`;
      const cards = P ? [{ label: "Planned hours", value: n0(o.plan), unit: "h", sub: `${o.units} units × ${n0(o.cal)} days × ${P[0]} h` }, { label: "Operating hours", value: n0(o.opc), unit: "h", sub: `avg ${n2(o.opc / Math.max(1, o.n))} h per day reported` },
          { label: "Standby hours", value: n0(o.stby), unit: "h" }, { label: "Breakdown hours", value: n0(o.bd), unit: "h", sub: "planned − (operating + standby)" },
          { label: "Mechanical availability", value: p0(K.MA), sub: "(planned − breakdown) ÷ planned", tone: K.MA >= 85 ? "good" : K.MA < 70 ? "bad" : "" },
          { label: "Use of availability", value: p0(K.UA), sub: "operating ÷ (operating + standby)", tone: K.UA >= 75 ? "good" : K.UA < 50 ? "bad" : "" },
          { label: "Effective utilization", value: p0(K.EU), sub: "operating ÷ planned", tone: K.EU >= 60 ? "good" : K.EU < 35 ? "bad" : "" }]
        : [{ label: "Recorded hours", value: n0(o.T), unit: "h" }, { label: "Operating hours", value: n0(o.op), unit: "h" }, { label: "Effective utilization", value: p0(K.EU), sub: "operating ÷ recorded" }];
      const cols = P ? ["Unit", "New code", "Days reported", "Planned h", "Operating h", "Standby h", "Breakdown h", "MA", "UA", "EU", o.odo ? "KM run" : "SMR (hrs)", "Low use", "Long down"] : ["Unit", "New code", "Days", "Recorded h", "Operating h", "EU", o.odo ? "KM run" : "SMR (hrs)"];
      const r = (lab, code, x) => { const Q = kp(x); return P ? [lab, code, n0(x.n), n0(x.plan), n2(x.opc), n2(x.stby), n2(x.bd), p0(Q.MA), p0(Q.UA), p0(Q.EU), meter(x), x.low === true ? "Yes" : typeof x.low === "number" ? x.low : "", x.ld === true ? "Yes" : typeof x.ld === "number" ? x.ld : ""] : [lab, code, n0(x.n), n2(x.T), n2(x.op), p0(Q.EU), meter(x)]; };
      const SO = P ? seasonOf(k) : {}, MK = P ? SM : [], kS = [{ name: "MA", color: C[0], get: (m) => pct(m.o.plan - m.o.bd, m.o.plan) }, { name: "UA", color: C[1], get: (m) => pct(m.o.opc, m.o.opc + m.o.stby) }, { name: "EU", color: C[2], get: (m) => pct(m.o.opc, m.o.plan) }];
      const tv = pref("eurd_tv_" + k, "All"), kSv = tv === "All" ? kS : kS.filter((x) => x.name === tv);
      const trend = P && MK.length ? panelT(`${cap(k)}: monthly trend`, `Operating season ${mlab(SM[0])} – ${mlab(SM.at(-1))}. Click a month to show only that month; click again to clear.`,
        seg([["All", "All"], ["MA", "MA"], ["UA", "UA"], ["EU", "EU"]], tv, (v) => { setPref("eurd_tv_" + k, v); draw(); }),
        lines(MK.map((x) => ({ label: mlab(x), k: x, o: SO[x] || { plan: 0, opc: 0, stby: 0, bd: 0 } })), kSv, "%", n0, { onPick: (m) => pickMonth(m.k), isPicked: (m) => !pickM || pickM === m.k }), legend(kSv.map((x) => [x.color, x.name]))) : "";
      return section(cap(k), sub, null, kpiCards(cards), trend, h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, cols.map((x, i) => h("th", { class: i > 1 ? "r" : "" }, x)))),
        h("tbody", {}, L.map(([id, x]) => h("tr", {}, r(unit(id)?.unit_no || "?", unit(id)?.new_code || "", x).map((y, i) => td(y, i, 1))))),
        h("tfoot", {}, h("tr", {}, r(`All ${cap(k)}`, "", o).map((y, i) => h("td", { class: i > 1 ? "r" : "" }, h("b", {}, y))))))));
    };
    const ass = h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Equipment type", "Planned operating h/day", "Standby h/day"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, Object.entries(PLAN).map(([k, [p, sb]]) => h("tr", {}, [cap(k), p, sb].map((x, i) => td(x, i)))))));
    body.replaceChildren(
      pickbar([pickM && [monthLabel(pickM), () => pickMonth(pickM)], ty.value && [cap(ty.value), () => pickType(ty.value)]]),
      section("KPIs by equipment type", "Dump trucks are left out: they will be measured from their haul trips.", null, h("div", { class: "cgrid" }, typeChart), typeTable),
      ...keys.map(block),
      section("Planning assumptions (2026 data)", `Planned hours = planned h/day × every calendar day in the date range, for each unit that reported at least once in the range, plus every unit marked LONG DOWN in Master data → Equipment (reported or not). A day with no EUR hours is breakdown. Operating hours above planned count as planned. Breakdown = planned − (operating + standby). A unit averaging under ${LOW * 100}% of its planned hours on the days it reported is low use: its standby counts as breakdown.`, null, ass));
  };
  root.append(h("div", { class: "dash" }, section("Equipment dashboard", "Availability and utilization from the EUR", h("div", { class: "row" }, h("label", { class: "row" }, "From ", from), h("label", { class: "row" }, " To ", to), " ", ty), body)));
  fillTy(); draw();
  DB.subscribe((t) => { if (root.isConnected && ["eur", "eur_activity", "equipment_unit"].includes(t)) { fillTy(); draw(); } });
}

export function equipmentPage(root) {
  const MODS = dashOnly() ? [["dash", "Dashboard"]] : entryOnly() ? [["eur", "EUR"]] : [["dash", "Dashboard"], ["eur", "EUR"], ["reports", "Output"]];
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => { const m = MODS.some((x) => x[0] === pref("eq_mod2", "dash")) ? pref("eq_mod2", "dash") : MODS[0][0];
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("eq_mod2", k); draw(); } }, l)));
    const pane = h("div", {}); body.replaceChildren(pane);
    if (m === "dash") dashboard(pane); else if (m === "reports") reportsPage(pane, "equipment"); else eurTab(pane); };
  root.append(tabs, body); draw();
}

/** KPIs per planned equipment type for a date range (for Reports): [{ ty, units, plan, opc, stby, bd, T, MA, UA, EU, ld, low }] */
export function typeKpis(from, to) {
  const rows = DB.live("eur").filter((r) => r.eur_date >= from && r.eur_date <= to), U = unitKpis(rows, from, to), by = {};
  for (const o of Object.values(U)) if (PLAN[o.ty]) (by[o.ty] ||= []).push(o);
  return Object.entries(by).sort().map(([ty, L]) => { const o = tot(L, ty); return { ...o, ...kp(o) }; });
}
/** per-unit KPIs for a date range (for Reports) */
export function unitRows(from, to) {
  const rows = DB.live("eur").filter((r) => r.eur_date >= from && r.eur_date <= to), U = unitKpis(rows, from, to);
  return Object.entries(U).filter(([, o]) => PLAN[o.ty]).map(([id, o]) => ({ unit: unit(id)?.unit_no || id, ...o, ...kp(o) })).sort((a, b) => a.ty.localeCompare(b.ty) || String(a.unit).localeCompare(String(b.unit)));
}
