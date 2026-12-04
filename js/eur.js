// Equipment page: Dashboard (availability and utilization KPIs) and EUR (equipment utilization report, with the gaps still to record).
import * as DB from "./db.js";
import { h, card, btn } from "./ui.js";
import { listView } from "./list.js";
import { formSheet } from "./forms.js";
import { span, shiftSpan, fmtT, fmtD, ODO_T, isFlex } from "./rules.js";
import { today, n0, n2, cap, isNum } from "./util.js";
import { C, bars, lines, panel, legend, kpiCards, section } from "./prodcharts.js";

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

function dashboard(root) {
  const last = DB.live("eur").reduce((m, r) => (r.eur_date > m ? r.eur_date : m), "") || today(), t = last < today() ? last : today();
  const from = h("input", { type: "date", value: pref("eurd_from", addDays(t, -29)) }), to = h("input", { type: "date", value: pref("eurd_to", t) });
  const types = () => [...new Set(DB.live("eur").map((r) => unit(r.unit_id)?.equip_type).filter(Boolean))].sort();
  const ty = h("select", {}), body = h("div", {});
  const fillTy = () => { const v = pref("eurd_type", ""); ty.replaceChildren(h("option", { value: "" }, "All types"), ...types().map((x) => h("option", { value: x, selected: x === v }, cap(x)))); };
  for (const [el, k] of [[from, "eurd_from"], [to, "eurd_to"], [ty, "eurd_type"]]) el.onchange = () => { setPref(k, el.value); draw(); };
  const draw = () => {
    const rows = DB.live("eur").filter((r) => (!from.value || r.eur_date >= from.value) && (!to.value || r.eur_date <= to.value) && (!ty.value || unit(r.unit_id)?.equip_type === ty.value));
    const G = gaps().filter((g) => (!from.value || g.eur_date >= from.value) && (!to.value || g.eur_date <= to.value) && (!ty.value || unit(g.unit_id)?.equip_type === ty.value));
    if (!rows.length) return body.replaceChildren(h("p", { class: "muted" }, "No EUR entries in this period. Record them under the EUR tab."), G.length ? section("Gaps to record", "", null, gapTable(G)) : "");
    const { all, byUnit, byType, byDay, byAct } = agg(rows), ud = Object.values(byUnit).reduce((s, o) => s + o.days.size, 0);
    const topDown = Object.entries(byUnit).filter(([, o]) => o.Down > 0).sort((a, b) => b[1].Down - a[1].Down).slice(0, 10);
    const TY = Object.keys(byType).sort().map((k) => ({ label: cap(k), o: byType[k] })), D = Object.keys(byDay).sort().map((k) => ({ label: k.slice(5), o: byDay[k] }));
    const hrsS = [{ name: "Operating", color: C[0], get: (m) => m.o.Operating }, { name: "Standby + delay", color: C[2], get: (m) => m.o.Standby + m.o.Delay }, { name: "Down", color: C[1], get: (m) => m.o.Down }];
    const kpiS = [{ name: "Mechanical availability", color: C[0], get: (m) => MA(m.o) }, { name: "Use of availability", color: C[1], get: (m) => UA(m.o) }];
    const cols = ["Unit", "New code", "Days", "Recorded h", "Operating h", "Standby h", "Delay h", "Down h", "MA", "UA", "EU", "SMR (hrs)", "KM run"];
    const row = (lab, code, o, odo) => [lab, code, o.days.size, n2(o.T), n2(o.Operating), n2(o.Standby), n2(o.Delay), n2(o.Down), p0(MA(o)), p0(UA(o)), p0(EU(o)), !odo && o.smr ? n2(o.smr) : "–", odo && o.km ? n0(o.km) : "–"];
    const unitsOf = (k) => Object.entries(byUnit).filter(([id]) => (unit(id)?.equip_type || "other") === k).sort((a, b) => String(unit(a[0])?.unit_no).localeCompare(String(unit(b[0])?.unit_no), undefined, { numeric: true }));
    const tcols = ["Equipment type", "Units", "Recorded h", "Operating h", "Down h", "MA", "UA", "EU", "SMR (hrs)", "KM run"];
    const typeTable = h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, tcols.map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
      h("tbody", {}, TY.map(({ label, o }, i) => { const k = Object.keys(byType).sort()[i], odo = ODO.has(k);
        return h("tr", {}, [label, o.units.size, n2(o.T), n2(o.Operating), n2(o.Down), p0(MA(o)), p0(UA(o)), p0(EU(o)), !odo && o.smr ? n2(o.smr) : "–", odo && o.km ? n0(o.km) : "–"].map((x, j) => h("td", { class: j ? "r" : "" }, x))); }))));
    const typeBlock = (k) => { const o = byType[k], odo = ODO.has(k), U = unitsOf(k), d = [...o.days].length;
      return section(cap(k), `${o.units.size} unit(s) reporting · ${odo ? "odometer (OMR): Total KM run" : "hour meter (SMR): Total SMR in hours"}`, null,
        kpiCards([{ label: "Recorded hours", value: n0(o.T), unit: "h", sub: `avg ${n2(o.T / Math.max(1, U.reduce((s, [, x]) => s + x.days.size, 0)))} h per unit-day` },
          { label: "Operating hours", value: n0(o.Operating), unit: "h" }, { label: "Down hours", value: n0(o.Down), unit: "h", sub: `standby ${n0(o.Standby)} h · delay ${n0(o.Delay)} h` },
          { label: "Mechanical availability", value: p0(MA(o)), tone: MA(o) >= 85 ? "good" : MA(o) < 70 ? "bad" : "" },
          { label: "Use of availability", value: p0(UA(o)), tone: UA(o) >= 75 ? "good" : UA(o) < 50 ? "bad" : "" }, { label: "Effective utilization", value: p0(EU(o)) },
          odo ? { label: "Total KM run", value: n0(o.km), unit: "km", sub: o.Operating && o.km ? `${n2(o.km / o.Operating)} km per operating h` : "" } : { label: "Total SMR", value: n0(o.smr), unit: "h", sub: o.opMeter ? `${p0(pct(o.smr, o.opMeter))} of operating time` : "" }]),
        h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, cols.map((x, i) => h("th", { class: i > 1 ? "r" : "" }, x)))),
          h("tbody", {}, U.map(([id, x]) => h("tr", {}, row(unit(id)?.unit_no || "?", unit(id)?.new_code || "", x, odo).map((y, i) => h("td", { class: i > 1 ? "r" : "" }, y))))),
          h("tfoot", {}, h("tr", {}, row(`All ${cap(k)}`, "", { ...o, days: { size: U.reduce((s, [, x]) => s + x.days.size, 0) } }, odo).map((y, i) => h("td", { class: i > 1 ? "r" : "" }, h("b", {}, y))))))));
    };
    body.replaceChildren(
      kpiCards([
        { label: "Units reported", value: n0(all.units.size), sub: `${n0(ud)} unit-days` },
        { label: "Recorded hours", value: n0(all.T), unit: "h", sub: `avg ${n2(all.T / Math.max(1, ud))} h per unit-day` },
        { label: "Operating hours", value: n0(all.Operating), unit: "h", sub: `avg ${n2(all.Operating / Math.max(1, ud))} h per unit-day` },
        { label: "Down hours", value: n0(all.Down), unit: "h", sub: `standby ${n0(all.Standby)} h · delay ${n0(all.Delay)} h` },
        { label: "Mechanical availability", value: p0(MA(all)), sub: "(recorded − down) ÷ recorded", tone: MA(all) >= 85 ? "good" : MA(all) < 70 ? "bad" : "" },
        { label: "Use of availability", value: p0(UA(all)), sub: "operating ÷ available", tone: UA(all) >= 75 ? "good" : UA(all) < 50 ? "bad" : "" },
        { label: "Effective utilization", value: p0(EU(all)), sub: "operating ÷ recorded" },
        { label: "Total SMR", value: n0(all.smr), unit: "h", sub: "hour-meter units" },
        all.km ? { label: "Total KM run", value: n0(all.km), unit: "km", sub: "odometer units: trucks and vehicles" } : null,
        { label: "Gaps to record", value: n0(G.length), sub: G.length ? "see the list below" : "all shifts complete", tone: G.length ? "bad" : "good" }]),
      h("div", { class: "cgrid" },
        panel("Hours by equipment type", "Recorded hours by category", bars(TY, hrsS, "h"), legend(hrsS.map((s) => [s.color, s.name]))),
        panel("Availability and utilization by type", "Percent", bars(TY, kpiS, "%", n0), legend(kpiS.map((s) => [s.color, s.name]))),
        panel("Daily trend", "Percent per day, all units in the filter", lines(D, kpiS, "%", n0), legend(kpiS.map((s) => [s.color, s.name]))),
        panel("Top downtime units", "Down hours (breakdown, PM, repairs)", topDown.length ? bars(topDown.map(([id, o]) => ({ label: unit(id)?.unit_no || "?", o })), [{ name: "Down", color: C[1], get: (m) => m.o.Down }], "h") : h("p", { class: "muted" }, "No down time in this period."))),
      section("KPIs by equipment type", "One block per type: hours, availability and utilization, SMR hours or KM run, then its units", null, typeTable),
      ...Object.keys(byType).sort().map(typeBlock),
      section("Hours by activity", "", null, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Activity", "Category", "Hours", "% of recorded", "Units"].map((x, i) => h("th", { class: i > 1 ? "r" : "" }, x)))),
        h("tbody", {}, Object.entries(byAct).sort((a, b) => b[1].hrs - a[1].hrs).map(([id, a]) => { const ac = DB.get("eur_activity", id);
          return h("tr", {}, h("td", {}, ac?.name || "?"), h("td", {}, ac?.category || ""), h("td", { class: "r" }, n2(a.hrs)), h("td", { class: "r" }, p0(pct(a.hrs, all.T))), h("td", { class: "r" }, a.units.size)); }))))),
      section("Gaps to record", "Time left out of a shift, or meter readings that do not follow on", null, gapTable(G)),
      h("p", { class: "muted small" }, "Mechanical availability = (recorded − down) ÷ recorded. Use of availability = operating ÷ (recorded − down). Effective utilization = operating ÷ recorded. Hours are actual clock time (where an imported 2026 row has no times, its hour-meter hours are used); Total SMR is in hours (hour-meter units); Total KM run is in kilometres (odometer units: trucks and vehicles). Categories come from EUR activities in Master data → EMD."));
  };
  root.append(h("div", { class: "dash" }, section("Equipment dashboard", "Availability and utilization from the EUR", h("div", { class: "row" }, h("label", { class: "row" }, "From ", from), h("label", { class: "row" }, " To ", to), " ", ty), body)));
  fillTy(); draw();
  DB.subscribe((t) => { if (root.isConnected && ["eur", "eur_activity", "equipment_unit"].includes(t)) { fillTy(); draw(); } });
}

export function equipmentPage(root) {
  const MODS = [["dash", "Dashboard"], ["eur", "EUR"]];
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => { const m = MODS.some((x) => x[0] === pref("eq_mod2", "dash")) ? pref("eq_mod2", "dash") : "dash";
    tabs.replaceChildren(...MODS.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("eq_mod2", k); draw(); } }, l)));
    const pane = h("div", {}); body.replaceChildren(pane);
    if (m === "dash") dashboard(pane); else eurTab(pane); };
  root.append(tabs, body); draw();
}
