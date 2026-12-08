// SMD: Daily laytime (ongoing shipments), Completed shipments and their printable reports, and the completion dialog.
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast, sheet, confirmBox } from "./ui.js";
import { canSeeRates } from "./incentive.js";
import { bars, panel, legend, C, kpiCards, section, yearNow, onYear } from "./prodcharts.js";
import { shipAlloc } from "./tf.js";
import { dashOnly } from "./access.js";
import { compute, cargo, frame, coverage, ongoing, completed, missing, vesselOf, dt, dshort, dhm, hhmm, n0, n2, n4, ms, iso, DAY, HR, catName, MON } from "./laytime.js";

const isOM = () => ["admin", "om"].includes(Auth.role());
const pad = (x) => String(x).padStart(2, "0");
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dlong = (t) => { const d = new Date(t); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);

/** shows a report full-screen so it prints on its own (Print / Close stay off the paper) */
export function printView(node) {
  document.getElementById("printroot")?.remove();
  const root = h("div", { id: "printroot" }, h("div", { class: "noprint pbar" }, btn("Print", () => window.print(), "primary"), btn("Close", () => root.remove())), node);
  document.body.append(root);
}
export const kv = (rows) => h("table", { class: "rep-kv" }, h("tbody", {}, rows.filter(Boolean).map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v === undefined || v === null ? "" : String(v))))));
export const tbl = (head, body, foot, cls = "") => h("table", { class: "rep-t " + cls }, h("thead", {}, h("tr", {}, head.map((x) => h("th", { class: x.startsWith(">") ? "r" : "" }, x.replace(/^>/, ""))))),
  h("tbody", {}, body.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: head[i]?.startsWith(">") ? "r" : "" }, c === undefined || c === null ? "" : String(c)))))), foot ? h("tfoot", {}, h("tr", {}, foot.map((c, i) => h("td", { class: head[i]?.startsWith(">") ? "r" : "" }, c)))) : "");
export const letterhead = (title, sub) => h("div", { class: "rep-head" }, h("div", { class: "rep-co" }, "CENTURY PEAK CORPORATION"), h("div", { class: "rep-co2" }, "Dinagat Operations · Loreto, Dinagat Islands"), h("h2", {}, title), sub ? h("div", { class: "rep-sub" }, sub) : "");
const SIGNS = [["Prepared by:", "SMD Superintendent"], ["Verified by:", "Operations Manager"], ["Approved by:", "Resident Mine Manager"]];
export const signs = () => h("div", { class: "rep-sign" }, SIGNS.map(([k, v]) => h("div", {}, h("div", { class: "lbl" }, k), h("div", { class: "line" }), v)));

/** one vessel, one report day (cut-off to cut-off) */
export function dailyReport(id, date) {
  const nm = DB.get("nomination", id), [from, to] = coverage(nm, date), c = compute(id, to, [from, to]), g = cargo(id, [from, to], to), money = canSeeRates();
  const no = Math.max(1, Math.floor((to - ms(c.arrival)) / DAY) + 1), inWin = c.rows.filter((r) => r.to > from && r.from < to);
  const started = !isNaN(c.start) && c.start < to, daysRun = !isNaN(ms(c.commencedLoading)) ? Math.max(0.01, (to - ms(c.commencedLoading)) / DAY) : NaN;
  const avg = g.toDate && daysRun ? g.toDate / daysRun : NaN, etc = g.balance && avg ? to + (g.balance / avg) * DAY : NaN;
  const stop = [...c.cats.entries()].map(([k, v]) => [k, hhmm(v.elapsed / HR), hhmm(v.counted / HR), hhmm((v.elapsed - v.counted) / HR)]);
  const events = inWin.map((r) => ({ t: Math.max(r.from, from), row: [dshort(Math.max(r.from, from)), dshort(Math.min(r.to, to)), hhmm((Math.min(r.to, to) - Math.max(r.from, from)) / HR), r.fac, hhmm((r.counted && r.to > r.from ? r.counted * (Math.min(r.to, to) - Math.max(r.from, from)) / (r.to - r.from) : 0) / HR), r.cat, r.e.description || ""] }));
  const miles = c.ev.filter((e) => e.milestone && ms(e.event_time) > from && ms(e.event_time) <= to).map((e) => ({ t: ms(e.event_time) + 1, row: [dshort(e.event_time), "", "", "", "", "Milestone", e.milestone] }));
  const sof = [...events, ...miles].sort((x, y) => x.t - y.t).map((x) => x.row);
  return h("div", { class: "rep" }, letterhead("DAILY LAYTIME REPORT", `Report No. ${no} · Coverage ${dt(from)} to ${dt(to)}`),
    h("div", { class: "rep-two" }, kv([["Vessel", vesselOf(nm)], ["Shipment / Voyage", `${nm.shipment_no} / ${nm.voyage_no || ""}`], ["Stowage plan", `${n0(c.qty)} WMT`], ["C/P load rate", `${n0(c.rate)} WMT/day`], ["Laytime allowed", isNaN(c.allowed) ? "—" : `${dhm(c.allowed)} (${n4(c.allowed)} days)`]]),
      kv([["Arrival", dt(c.arrival)], ["Notice of readiness", dt(c.nor)], ["Laytime commenced", isNaN(c.start) ? "Not yet" : dt(c.start)], ["Commenced loading", dt(c.commencedLoading)], ["Report cut-off", `${pad(new Date(to).getHours())}:${pad(new Date(to).getMinutes())}`]])),
    h("h4", {}, "Cargo (draft survey)"), kv([["Loaded in this report", `${n0(g.today)} WMT`], ["Previously loaded", `${n0(g.previous)} WMT`], ["Loaded to date", `${n0(g.toDate)} WMT (${(g.pct * 100).toFixed(1)}% of plan)`], ["Balance to load", `${n0(g.balance)} WMT`],
      ["Average per day since loading started", isNaN(avg) ? "—" : `${n0(avg)} WMT`], ["Truckloads to date", n0(g.tl)], ["Projected completion", isNaN(etc) ? "—" : dt(etc)]]),
    h("h4", {}, "Laytime"), tbl(["Activity", ">Elapsed (hh:mm)", ">Counted (hh:mm)", ">Not counted (hh:mm)"], stop, ["Total this report", hhmm(c.elapsedToday), hhmm(c.todayD * 24), hhmm(c.elapsedToday - c.todayD * 24)]),
    kv([["Time used to date", started ? `${dhm(c.used)} (${n4(c.used)} days)` : "Laytime not started"], [c.remaining >= 0 ? "Time remaining" : "Time exceeded (demurrage)", started && !isNaN(c.allowed) ? dhm(Math.abs(c.remaining)) : "—"],
      money && c.demRate && started ? [c.remaining >= 0 ? "Despatch if loading ended now (USD)" : "Demurrage so far (USD)", n2(c.remaining >= 0 ? c.despatch : c.demurrage)] : null]),
    h("h4", {}, "Statement of facts in this report"), tbl(["From", "Until", ">Hours", ">Factor", ">Counted", "Activity", "Remarks"], sof, null, "small"),
    h("h4", {}, "Draft survey"), tbl(["Report", "Survey as of", ">Loaded (WMT)", ">To date (WMT)", ">Balance (WMT)", ">Truckloads"], g.upto.map((r, i) => { const to2 = g.upto.slice(0, i + 1).reduce((s, x) => s + (+x.loaded_today_wmt || 0), 0); return [r.report_no, dt(r.survey_as_of), n0(r.loaded_today_wmt), n0(to2), n0(Math.max(0, g.plan - to2)), r.truckloads_today ? n0(r.truckloads_today) : ""]; }),
      ["Total", "", n0(g.toDate), n0(g.toDate), n0(g.balance), n0(g.tl)], "small"), signs());
}

/** the final laytime statement of a completed shipment */
export function finalReport(id) {
  const nm = DB.get("nomination", id), c = compute(id), g = cargo(id), money = canSeeRates();
  const rows = c.rows.sort((a, b) => a.from - b.from).map((r) => [dshort(r.from), dshort(r.to), hhmm(r.dur / HR), r.fac, hhmm(r.counted / HR), r.cat, r.e.description || ""]);
  return h("div", { class: "rep" }, letterhead("LAYTIME COMPUTATION", `${vesselOf(nm)} · Voyage ${nm.voyage_no || ""} · Shipment ${nm.shipment_no}`),
    h("div", { class: "rep-two" }, kv([["Vessel", vesselOf(nm)], ["Voyage", nm.voyage_no], ["Shipment", nm.shipment_no], ["Cargo", "Nickel ore in bulk (DSO)"], ["Quantity loaded (B/L)", `${n0(c.qty)} WMT`], ["C/P load rate", `${n0(c.rate)} WMT/day`], ["Laytime allowed", `${dhm(c.allowed)} (${n4(c.allowed)} days)`]]),
      kv([["Arrival", dt(c.arrival)], ["Notice of readiness", dt(c.nor)], ["Laytime commenced", dt(c.start)], ["Commenced loading", dt(c.commencedLoading)], ["Laytime completed", dt(c.end)], ["Vessel sailed", dt(c.sailed)], ["Demurrage rate", money && c.demRate ? `USD ${n0(c.demRate)}/day` : ""]])),
    h("h4", {}, "Result"), kv([["Laytime allowed", `${dhm(c.allowed)} (${n4(c.allowed)} days)`], ["Laytime used", `${dhm(c.used)} (${n4(c.used)} days)`], [c.remaining >= 0 ? "Time saved" : "Time lost", `${dhm(Math.abs(c.remaining))} (${n4(Math.abs(c.remaining))} days)`],
      money && c.demRate ? [c.remaining >= 0 ? `Despatch earned (USD ${n0(c.despRate)}/day)` : "Demurrage payable (USD)", "USD " + n2(c.remaining >= 0 ? c.despatch : c.demurrage)] : null]),
    h("h4", {}, "Time sheet"), tbl(["From", "Until", ">Hours", ">Factor", ">Counted", "Activity", "Remarks"], rows, ["Laytime used", "", "", "", hhmm(c.used * 24), "", dhm(c.used)], "small"),
    h("h4", {}, "Draft survey"), tbl(["Report", "Survey as of", ">Loaded (WMT)", ">Truckloads"], g.all.map((r) => [r.report_no, dt(r.survey_as_of), n0(r.loaded_today_wmt), r.truckloads_today ? n0(r.truckloads_today) : ""]), ["Total", "", n0(g.toDate), n0(g.tl)], "small"),
    signs());
}

const row = (cells) => h("tr", {}, cells.map((x) => (x instanceof Node ? x : h("td", {}, x === null || x === undefined ? "" : String(x)))));
const nowLocal = () => { const d = new Date(Date.now()); return iso(d.getTime()); };

const vcard = (nm, rows, acts, cls = "") => h("div", { class: "vcard " + cls }, h("div", { class: "vhead" }, h("b", {}, `${nm.shipment_no} · ${vesselOf(nm)}`), nm.voyage_no ? h("span", { class: "muted" }, ` · Voyage ${nm.voyage_no}`) : "", h("span", { class: "acts" }, acts)),
  h("table", { class: "vtbl" }, h("tbody", {}, rows.filter(Boolean).map(([k, v, c]) => h("tr", {}, h("th", {}, k), h("td", { class: c || "" }, v === undefined || v === null || v === "" ? "—" : String(v)))))));

/** Ongoing shipments: one table per vessel, laytime to the report cut-off, with the printable daily report */
export function dailyLaytime(root) {
  const first = ongoing()[0], cut = coverage(first || {}, ymd(Date.now()))[1];
  const date = h("input", { type: "date", value: pref("lt_date", ymd(Date.now() >= cut ? Date.now() : Date.now() - DAY)), onchange: () => { setPref("lt_date", date.value); draw(); } }), box = h("div", { class: "vgrid" });
  const draw = () => {
    const list = ongoing();
    if (!list.length) return box.replaceChildren(h("p", { class: "muted" }, "No ongoing shipments. A shipment appears here as soon as it is nominated and stays until the Operations Manager completes it."));
    box.replaceChildren(...list.map((nm) => {
      const [from, to] = coverage(nm, date.value), c = compute(nm.id, to, [from, to]), g = cargo(nm.id, [from, to], to), started = !isNaN(c.start) && c.start < to;
      const days = !isNaN(ms(c.commencedLoading)) ? Math.max(0.01, (to - ms(c.commencedLoading)) / DAY) : NaN, avg = g.toDate && days ? g.toDate / days : NaN, miss = missing(nm.id);
      return vcard(nm, [["Laytime commenced", isNaN(c.start) ? "Not yet" : dt(c.start)], ["Laytime completed", isNaN(c.end) ? "Not yet" : dt(c.end)],
        ["Laytime allowed", isNaN(c.allowed) ? "" : dhm(c.allowed)], ["Laytime used", started ? dhm(c.used) : ""],
        ["Remaining", started && !isNaN(c.allowed) ? (c.remaining < 0 ? "-" : "") + dhm(Math.abs(c.remaining)) : "", started && c.remaining < 0 ? "badtxt" : ""],
        ["Loaded to date", `${n0(g.toDate)} WMT (${(g.pct * 100).toFixed(0)}%)`], ["Loaded this report day", g.today ? `${n0(g.today)} WMT` : ""],
        ["Projected completion", g.balance && avg ? dt(to + (g.balance / avg) * DAY) : g.toDate ? "Loading complete" : ""],
        ["SOF events", `${c.ev.length}${miss.length ? " · missing " + miss.join(", ") : ""}`]],
        [btn("Daily report", () => printView(dailyReport(nm.id, date.value)), "primary"), isOM() ? btn("Complete", () => completeDialog(nm.id, draw)) : ""]);
    }));
  };
  root.append(card("Daily laytime", h("div", { class: "bar" }, "Report day (ends at the cut-off)", date), box,
    h("p", { class: "muted small" }, "Cut-off 08:00 for 2026 shipments (07:00 from 2027). Each report covers the 24 hours before the cut-off. Laytime counts the SOF periods times their factor, like the laytime workbooks.")));
  draw();
  DB.subscribe((t) => { if (root.isConnected && ["nomination"].includes(t)) draw(); });   // SOF edits show on the next visit; no redraw while you work
}

/** KPIs of one completed shipment */
const kpi = (nm) => { const c = compute(nm.id), a = ms(c.commencedLoading), b = ms(c.completedLoading), dur = b > a ? (b - a) / DAY : NaN;
  return { nm, c, arr: ms(c.arrival), lcS: c.start, cl: a, cc: b, lcE: c.end, sail: ms(c.sailed), dur, rate: dur ? c.qty / dur : NaN }; };

/** summary table of the completed shipments */
function kpiTable(K, money) {
  const sum = (f) => K.reduce((s, k) => s + (isNaN(f(k)) ? 0 : f(k)), 0), ok = (f) => K.filter((k) => !isNaN(f(k))).length;
  const qty = sum((k) => k.c.qty), dur = sum((k) => k.dur), used = sum((k) => k.c.used), allw = sum((k) => k.c.allowed);
  const head = ["Shipment", "Vessel", "Commenced loading", "Completed loading", ">Quantity (WMT)", ">Loading duration (cal. days)", ">Loading rate (WMT/cal. day)", ">Laytime allowed (d)", ">Time used (d)", ">Time saved (d)", ">Time lost (d)", ...(money ? [">Despatch (USD)", ">Demurrage (USD)"] : [])];
  const body = K.map((k) => [k.nm.shipment_no, vesselOf(k.nm), dshort(k.cl), dshort(k.cc), n0(k.c.qty), isNaN(k.dur) ? "—" : n2(k.dur), isNaN(k.rate) ? "—" : n0(k.rate), n4(k.c.allowed), n4(k.c.used), k.c.saved ? n4(k.c.saved) : "—", k.c.lost ? n4(k.c.lost) : "—", ...(money ? [k.c.despatch ? n2(k.c.despatch) : "—", k.c.demurrage ? n2(k.c.demurrage) : "—"] : [])]);
  const foot = ["Total / average", `${K.length} shipments`, "", "", n0(qty), `${n2(dur)} (avg ${n2(dur / (ok((k) => k.dur) || 1))})`, dur ? n0(qty / dur) : "—", n4(allw), n4(used), n4(sum((k) => k.c.saved)), n4(sum((k) => k.c.lost)), ...(money ? [n2(sum((k) => k.c.despatch)), n2(sum((k) => k.c.demurrage))] : [])];
  return tbl(head, body, foot, "small kpi");
}

/** charts of the KPI table: one panel per KPI, shipments in loading order; a dashed line marks the average */
function kpiCharts(K, money) {
  const M = K.map((k) => ({ label: k.nm.shipment_no, k })), avg = (f) => { const v = K.map(f).filter((x) => isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; };
  const f2 = (x) => (isFinite(x) ? x.toFixed(2) : "—"), f4 = (x) => (isFinite(x) ? x.toFixed(4) : "—");
  const one = (name, get, unit, fmt, title, sub, ref = true) => panel(title, sub, bars(M, [{ name, color: C[0], get: (m) => get(m.k) }], unit, fmt, ref ? { value: avg(get), label: "avg" } : null));
  return h("div", { class: "cgrid" },
    one("Quantity", (k) => k.c.qty, "WMT", undefined, "Quantity loaded", "B/L quantity per shipment, WMT"),
    one("Loading duration", (k) => k.dur, "days", f2, "Loading duration", "Commenced to completed loading, calendar days"),
    one("Loading rate", (k) => k.rate, "WMT/day", undefined, "Loading rate", "Quantity ÷ loading duration, WMT per calendar day"),
    panel("Laytime allowed vs time used", "Days per shipment", bars(M, [{ name: "Laytime allowed", color: C[0], get: (m) => m.k.c.allowed }, { name: "Time used", color: C[1], get: (m) => m.k.c.used }], "days", f4),
      legend([[C[0], "Laytime allowed"], [C[1], "Time used"]])),
    one("Time saved", (k) => k.c.saved - k.c.lost, "days", f4, "Time saved", "Allowed − used, days (below zero = time lost)"),
    money ? one("Despatch", (k) => k.c.despatch - k.c.demurrage, "USD", undefined, "Despatch earned", "USD per shipment (below zero = demurrage)") : "");
}

/** Gantt: arrival to sailing per shipment, coloured by stage */
function gantt(K) {
  const st = (k) => [k.arr, k.lcS, k.cl, k.cc, k.lcE, k.sail].filter((x) => !isNaN(x)), lo = Math.min(...K.flatMap(st)), hi = Math.max(...K.flatMap(st));
  const t0 = new Date(lo); t0.setHours(0, 0, 0, 0); const d0 = t0.getTime(), span = Math.ceil((hi - d0) / DAY + 8) * DAY, X = (t) => ((t - d0) / span) * 100;
  const seg = (a, b, cls, tip) => (isNaN(a) || isNaN(b) || b <= a ? "" : h("div", { class: "gseg " + cls, style: `left:${X(a)}%;width:${X(b) - X(a)}%`, title: tip }));
  const ticks = []; for (let t = d0; t <= d0 + span; t += DAY) { const d = new Date(t); const dm = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); if (d.getDate() === 1 || (d.getDate() % 7 === 1 && d.getDate() > 3 && dm - d.getDate() > 3)) ticks.push(h("div", { class: "gtick" + (d.getDate() === 1 ? " m" : ""), style: `left:${X(t)}%` }, d.getDate() === 1 ? `${MON[d.getMonth()]}` : String(d.getDate()))); }
  const rows = [...K].sort((a, b) => (a.arr || a.cl) - (b.arr || b.cl)).map((k) => h("div", { class: "grow" }, h("div", { class: "glab" }, `${k.nm.shipment_no} · ${vesselOf(k.nm)}`),
    h("div", { class: "gtrack" }, seg(k.arr, k.cl, "wait", `Arrival ${dt(k.arr)} → commenced loading ${dt(k.cl)}`), seg(k.cl, k.cc, "load", `Loading ${dt(k.cl)} → ${dt(k.cc)} · ${n2(k.dur)} days`),
      seg(k.cc, isNaN(k.sail) ? k.lcE : k.sail, "post", `Completed loading ${dt(k.cc)} → ${isNaN(k.sail) ? "laytime completed" : "sailed"} ${dt(isNaN(k.sail) ? k.lcE : k.sail)}`),
      h("span", { class: "gtxt", style: `left:${X(Math.max(...st(k)))}%` }, `${dshort(k.cl).slice(0, 6)} – ${dshort(k.cc).slice(0, 6)}`))));
  return h("div", { class: "gantt" }, h("div", { class: "grow ghead" }, h("div", { class: "glab" }, ""), h("div", { class: "gtrack axis" }, ticks)), rows,
    h("div", { class: "glegend" }, h("span", {}, h("i", { class: "gseg wait" }), "Arrival to commenced loading"), h("span", {}, h("i", { class: "gseg load" }), "Loading"), h("span", {}, h("i", { class: "gseg post" }), "Completed loading to sailing")));
}
function summaryReport(K, money) {
  return h("div", { class: "rep wide" }, letterhead("COMPLETED SHIPMENTS SUMMARY", `${K.length} shipments · ${dlong(Math.min(...K.map((k) => k.arr || k.cl)))} to ${dlong(Math.max(...K.map((k) => k.sail || k.lcE)))}`),
    h("h4", {}, "Key performance"), kpiTable(K, money), h("h4", {}, "Shipment timeline (actual dates)"), gantt(K),
    h("p", { class: "muted small" }, "Loading duration = commenced loading to completed loading (calendar days). Loading rate = quantity ÷ loading duration. Time used and saved per the laytime computation (SOF periods × factor)."), signs());
}

/** Completed shipments: one table per vessel, each with its final laytime report */
/** Shipping dashboard: the year's shipments in charts and a summary table. Despatch and demurrage show for the roles that see rates and for top management. */
export function shippingDash(root) {
  const box = h("div", {});
  const draw = () => {
    const Y = yearNow(), money = canSeeRates() || dashOnly(), yr = (k) => { const t = [k.cc, k.cl, k.lcS, k.arr, ms(k.nm.eta)].find((x) => isFinite(x)); return isFinite(t) ? String(new Date(t).getFullYear()) : ""; };
    const K = completed().map(kpi).filter((k) => yr(k) === Y).sort((a, b) => (a.cl || a.arr) - (b.cl || b.arr)), open = ongoing().map((nm) => ({ nm, g: cargo(nm.id) }));
    const M = MON.map((label, i) => ({ label, p: `${Y}-${String(i + 1).padStart(2, "0")}`, wmt: 0, n: new Set() })), by = Object.fromEntries(M.map((m) => [m.p, m]));
    for (const a of shipAlloc()) { const m = by[a.p]; if (m) { m.wmt += a.wmt; m.n.add(a.n); } }
    const X = M.filter((m) => m.wmt > 0), sm = (f) => K.reduce((p, k) => p + (isFinite(f(k)) ? f(k) : 0), 0), av = (f) => { const v = K.map(f).filter((x) => isFinite(x)); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : NaN; };
    const qty = sm((k) => k.c.qty), days = sm((k) => k.dur), saved = sm((k) => k.c.saved), lost = sm((k) => k.c.lost), desp = sm((k) => k.c.despatch), dem = sm((k) => k.c.demurrage);
    if (!K.length && !open.length && !X.length) return box.replaceChildren(h("p", { class: "muted" }, `No shipments recorded for ${Y}.`));
    box.replaceChildren(h("div", { class: "dash" },
      section("Shipping", `${Y} · ${K.length} completed shipment(s), ${open.length} ongoing`, null,
        kpiCards([{ label: "Shipments Completed", value: String(K.length), sub: open.length ? `${open.length} ongoing` : "none ongoing" },
          { label: "Ore Shipped", value: n0(qty), unit: "WMT", sub: K.length ? `avg ${n0(qty / K.length)} per shipment` : "" },
          { label: "Loading Rate", value: days ? n0(qty / days) : "–", unit: "WMT/day", sub: isFinite(av((k) => k.dur)) ? `avg ${n2(av((k) => k.dur))} days per shipment` : "" },
          { label: "Laytime Used", value: n2(sm((k) => k.c.used)), unit: "days", sub: `allowed ${n2(sm((k) => k.c.allowed))} days` },
          { label: "Time Saved", value: n2(saved), unit: "days", sub: lost ? `time lost ${n2(lost)} days` : "no time lost", tone: lost > saved ? "bad" : "good" },
          money ? { label: "Despatch Earned", value: n0(desp), unit: "USD", sub: K.length ? `avg ${n0(desp / K.length)} per shipment` : "", tone: "good" } : null,
          money ? { label: "Demurrage Paid", value: n0(dem), unit: "USD", sub: dem ? `${K.filter((k) => k.c.demurrage).length} shipment(s)` : "none", tone: dem ? "bad" : "" } : null]),
        X.length ? h("div", { class: "cgrid" }, panel("Ore Shipped by Month", "WMT by loading month (draft survey dates)", bars(X, [{ name: "Ore shipped", color: C[0], get: (m) => m.wmt }], "WMT")),
          panel("Shipments Loading by Month", "Number of vessels loading in the month", bars(X, [{ name: "Shipments", color: C[1], get: (m) => m.n.size }], "shipments"))) : "",
        K.length ? kpiCharts(K, money) : ""),
      K.length ? section("Shipment Timeline", "Actual dates, arrival to sailing", null, h("div", { class: "cpanel" }, gantt(K))) : "",
      K.length ? section("Summary by Shipment", "Completed shipments", null, h("div", { class: "tbl" }, kpiTable(K, money))) : "",
      open.length ? section("Ongoing Shipments", null, null, h("div", { class: "tbl" }, tbl(["Shipment", "Vessel", "Status", "ETA", ">Planned (WMT)", ">Loaded to date (WMT)", ">Loaded %"],
        open.map(({ nm, g }) => { const plan = +nm.stowage_plan_wmt || +nm.bl_qty_wmt || 0; return [nm.shipment_no, vesselOf(nm), nm.state || "", nm.eta ? dshort(nm.eta) : "", plan ? n0(plan) : "—", g.toDate ? n0(g.toDate) : "—", plan && g.toDate ? `${Math.round((g.toDate / plan) * 100)}%` : "—"]; }), null, "small"))) : ""));
  };
  root.append(box); draw(); onYear(root, draw);
  DB.subscribe((t) => { if (root.isConnected && ["nomination", "sof_event", "draft_survey_report"].includes(t)) draw(); });
}

export function completedList(root) {
  const box = h("div", {}), money = canSeeRates();
  const draw = () => {
    const list = completed();
    if (!list.length) return box.replaceChildren(h("p", { class: "muted" }, "No completed shipments yet. The Operations Manager completes a shipment from Daily entry or Daily laytime once all its SOF events are encoded."));
    const rows = list.map((nm) => ({ nm, c: compute(nm.id), g: cargo(nm.id) }));
    const tot = rows.reduce((s, x) => ({ saved: s.saved + x.c.saved, lost: s.lost + x.c.lost, d: s.d + x.c.despatch, m: s.m + x.c.demurrage }), { saved: 0, lost: 0, d: 0, m: 0 });
    const K = list.map(kpi).sort((a, b) => (a.cl || a.arr) - (b.cl || b.arr));
    const dday = (t) => (isFinite(t) ? new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");
    const av = (f) => { const v = K.map(f).filter((x) => isFinite(x)); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : NaN; }, sm = (f) => K.reduce((p, k) => p + (isFinite(f(k)) ? f(k) : 0), 0);
    const qty = sm((k) => k.c.qty), days = sm((k) => k.dur), durs = K.map((k) => k.dur).filter(isFinite), lo = Math.min(...K.map((k) => k.cl).filter(isFinite)), hi = Math.max(...K.map((k) => k.cc).filter(isFinite));
    box.replaceChildren(h("div", { class: "dash" },
      section("Shipment performance", `${K.length} completed shipment(s) · loading ${dday(lo)} to ${dday(hi)}`, btn("Print summary", () => printView(summaryReport(K, money)), "primary"),
        kpiCards([
          { label: "Shipments completed", value: String(K.length), sub: `${n0(sm((k) => k.c.ev.length))} SOF events` },
          { label: "Total quantity", value: n0(qty), unit: "WMT", sub: `avg ${n0(qty / K.length)} per shipment` },
          { label: "Loading duration", value: n2(av((k) => k.dur)), unit: "days avg", sub: durs.length ? `range ${n2(Math.min(...durs))} – ${n2(Math.max(...durs))} days` : "" },
          { label: "Loading rate", value: n0(qty / days), unit: "WMT/day", sub: `avg of shipments ${n0(av((k) => k.rate))}` },
          { label: "Laytime allowed", value: n2(sm((k) => k.c.allowed)), unit: "days", sub: `avg ${n2(av((k) => k.c.allowed))} per shipment` },
          { label: "Time used", value: n2(sm((k) => k.c.used)), unit: "days", sub: `avg ${n2(av((k) => k.c.used))} per shipment` },
          { label: "Time saved", value: n2(tot.saved), unit: "days", sub: tot.lost ? `time lost ${n2(tot.lost)} days` : `avg ${n2(tot.saved / K.length)} per shipment`, tone: "good" },
          money ? { label: "Despatch earned", value: n0(tot.d), unit: "USD", sub: `avg ${n0(tot.d / K.length)} per shipment`, tone: "good" } : null,
          money ? { label: "Demurrage paid", value: n0(tot.m), unit: "USD", sub: tot.m ? `${K.filter((k) => k.c.demurrage).length} shipment(s)` : "none", tone: tot.m ? "bad" : "" } : null]),
        kpiCharts(K, money)),
      section("Shipment timeline", "Actual dates, arrival to sailing", null, h("div", { class: "cpanel" }, gantt(K))),
      section("Key performance by shipment", null, null, h("div", { class: "tbl" }, kpiTable(K, money)))),
      h("h4", {}, "Per shipment"),
      h("p", { class: "sumline" }, h("b", {}, `${list.length} completed`), ` · time saved ${n4(tot.saved)} d · time lost ${n4(tot.lost)} d`, money ? ` · despatch USD ${n2(tot.d)} · demurrage USD ${n2(tot.m)}` : ""),
      h("div", { class: "vgrid" }, rows.map(({ nm, c, g }) => vcard(nm, [["Laytime commenced", dt(c.start)], ["Laytime completed", dt(c.end)], ["Vessel sailed", dt(c.sailed)],
        ["Quantity (B/L)", c.qty ? `${n0(c.qty)} WMT` : ""], ["Laytime allowed", isNaN(c.allowed) ? "No quantity or C/P rate on the nomination" : `${dhm(c.allowed)} (${n4(c.allowed)} d)`], ["Laytime used", `${dhm(c.used)} (${n4(c.used)} d)`],
        isNaN(c.remaining) ? null : [c.remaining >= 0 ? "Time saved" : "Time lost", `${dhm(Math.abs(c.remaining))} (${n4(Math.abs(c.remaining))} d)`, c.remaining < 0 ? "badtxt" : ""],
        money ? [c.remaining >= 0 ? "Despatch (USD)" : "Demurrage (USD)", n2(c.remaining >= 0 ? c.despatch : c.demurrage)] : null, ["Loaded (draft survey)", g.toDate ? `${n0(g.toDate)} WMT` : ""]],
        [btn("Final report", () => printView(finalReport(nm.id)), "primary"), isOM() ? btn("Reopen", async () => { await reopen(nm); draw(); }) : ""], "done"))));
  };
  root.append(card("Completed shipments", box)); draw();
  DB.subscribe((t) => { if (root.isConnected && t === "nomination") draw(); });
}

async function reopen(nm) {
  if (!(await confirmBox(`Reopen ${nm.shipment_no}? It returns to Daily entry and Daily laytime, and its SOF, LCT trips and draft surveys can be changed again.`, "Reopen"))) return;
  const { derive } = await import("./rules.js"); await DB.save("nomination", derive("nomination", { ...nm, state: "loading" }), nm); toast("Shipment reopened");
}

/** The Operations Manager completes a shipment once all its SOF events are encoded. Laytime commenced and completed are read from the SOF. */
export async function completeDialog(id, after) {
  const nm = DB.get("nomination", id), miss = missing(id);
  if (miss.length) return toast(`${nm.shipment_no}: the SOF has no ${miss.join(" and ")} event yet. Encode it first.`, true);
  const c = compute(id), field = (l, el) => h("label", { class: "fld" }, h("span", {}, l), el);
  const dem = h("input", { type: "number", step: "any", value: nm.dem_rate_usd_day ?? "" }), pct = h("input", { type: "number", step: "any", value: nm.despatch_pct === null || nm.despatch_pct === undefined || nm.despatch_pct === "" ? 50 : +nm.despatch_pct * 100 });
  sheet(`Complete ${nm.shipment_no} · ${vesselOf(nm)}`, h("div", {}, h("p", { class: "muted" }, "From the SOF. Once completed, the shipment moves to Completed and its SOF, LCT trips and draft surveys lock for everyone except the Operations Manager."),
    kv([["SOF events", c.ev.length], ["Laytime commenced", dt(c.start)], ["Laytime completed", dt(c.end)], ["Vessel sailed", dt(c.sailed) || "not in the SOF"], ["Laytime allowed", dhm(c.allowed)], ["Laytime used", dhm(c.used)], [c.remaining >= 0 ? "Time saved" : "Time lost", dhm(Math.abs(c.remaining))]]),
    canSeeRates() ? field("Demurrage rate (USD/day)", dem) : "", canSeeRates() ? field("Despatch (% of demurrage)", pct) : ""),
    [{ label: "Cancel", onclick: (x) => x() }, { label: "Complete shipment", cls: "primary", onclick: async (x) => {
      const { derive } = await import("./rules.js"), money = canSeeRates();
      await DB.save("nomination", derive("nomination", { ...nm, state: "completed", ...(money ? { dem_rate_usd_day: dem.value === "" ? null : +dem.value, despatch_pct: pct.value === "" ? 0.5 : +pct.value / 100 } : {}) }), nm);
      x(); toast(`${nm.shipment_no} completed`); after?.();
    } }]);
}
