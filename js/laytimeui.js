// SMD: Daily laytime (ongoing shipments), Completed shipments and their printable reports, and the completion dialog.
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast, sheet, confirmBox } from "./ui.js";
import { canSeeRates } from "./incentive.js";
import { compute, cargo, frame, coverage, ongoing, completed, vesselOf, dt, dshort, dhm, hhmm, n0, n2, ms, iso, DAY, HR, catName, MON } from "./laytime.js";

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
const kv = (rows) => h("table", { class: "rep-kv" }, h("tbody", {}, rows.filter(Boolean).map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v === undefined || v === null ? "" : String(v))))));
const tbl = (head, body, foot, cls = "") => h("table", { class: "rep-t " + cls }, h("thead", {}, h("tr", {}, head.map((x) => h("th", { class: x.startsWith(">") ? "r" : "" }, x.replace(/^>/, ""))))),
  h("tbody", {}, body.map((r) => h("tr", {}, r.map((c, i) => h("td", { class: head[i]?.startsWith(">") ? "r" : "" }, c === undefined || c === null ? "" : String(c)))))), foot ? h("tfoot", {}, h("tr", {}, foot.map((c, i) => h("td", { class: head[i]?.startsWith(">") ? "r" : "" }, c)))) : "");
const letterhead = (title, sub) => h("div", { class: "rep-head" }, h("div", { class: "rep-co" }, "CENTURY PEAK CORPORATION"), h("div", { class: "rep-co2" }, "Dinagat Operations · Loreto, Dinagat Islands"), h("h2", {}, title), sub ? h("div", { class: "rep-sub" }, sub) : "");
const signs = (a, b, c) => h("div", { class: "rep-sign" }, [a, b, c].filter(Boolean).map((x) => h("div", {}, h("div", { class: "line" }), x)));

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
    h("div", { class: "rep-two" }, kv([["Vessel", vesselOf(nm)], ["Shipment / Voyage", `${nm.shipment_no} / ${nm.voyage_no || ""}`], ["Stowage plan", `${n0(c.qty)} WMT`], ["C/P load rate", `${n0(c.rate)} WMT/day`], ["Laytime allowed", isNaN(c.allowed) ? "—" : `${dhm(c.allowed)} (${n2(c.allowed)} days)`]]),
      kv([["Arrival", dt(c.arrival)], ["Notice of readiness", dt(c.nor)], ["Laytime commenced", isNaN(c.start) ? "Not yet" : dt(c.start)], ["Commenced loading", dt(c.commencedLoading)], ["Report cut-off", `${pad(new Date(to).getHours())}:${pad(new Date(to).getMinutes())}`]])),
    h("h4", {}, "Cargo (draft survey)"), kv([["Loaded in this report", `${n0(g.today)} WMT`], ["Previously loaded", `${n0(g.previous)} WMT`], ["Loaded to date", `${n0(g.toDate)} WMT (${(g.pct * 100).toFixed(1)}% of plan)`], ["Balance to load", `${n0(g.balance)} WMT`],
      ["Average per day since loading started", isNaN(avg) ? "—" : `${n0(avg)} WMT`], ["Truckloads to date", n0(g.tl)], ["Projected completion", isNaN(etc) ? "—" : dt(etc)]]),
    h("h4", {}, "Laytime"), tbl(["Activity", ">Elapsed (hh:mm)", ">Counted (hh:mm)", ">Not counted (hh:mm)"], stop, ["Total this report", hhmm(c.elapsedToday), hhmm(c.todayD * 24), hhmm(c.elapsedToday - c.todayD * 24)]),
    kv([["Time used to date", started ? `${dhm(c.used)} (${n2(c.used)} days)` : "Laytime not started"], [c.remaining >= 0 ? "Time remaining" : "Time exceeded (demurrage)", started && !isNaN(c.allowed) ? dhm(Math.abs(c.remaining)) : "—"],
      money && c.demRate && started ? [c.remaining >= 0 ? "Despatch if loading ended now (USD)" : "Demurrage so far (USD)", n2(c.remaining >= 0 ? c.despatch : c.demurrage)] : null]),
    h("h4", {}, "Statement of facts in this report"), tbl(["From", "Until", ">Hours", ">Factor", ">Counted", "Activity", "Remarks"], sof, null, "small"),
    h("h4", {}, "Draft survey"), tbl(["Report", "Survey as of", ">Loaded (WMT)", ">To date (WMT)", ">Balance (WMT)", ">Truckloads"], g.upto.map((r, i) => { const to2 = g.upto.slice(0, i + 1).reduce((s, x) => s + (+x.loaded_today_wmt || 0), 0); return [r.report_no, dt(r.survey_as_of), n0(r.loaded_today_wmt), n0(to2), n0(Math.max(0, g.plan - to2)), r.truckloads_today ? n0(r.truckloads_today) : ""]; }),
      ["Total", "", n0(g.toDate), n0(g.toDate), n0(g.balance), n0(g.tl)], "small"), signs("Prepared by: SMD", "Noted by: Operations Manager"));
}

/** the final laytime statement of a completed shipment */
export function finalReport(id) {
  const nm = DB.get("nomination", id), c = compute(id), g = cargo(id), money = canSeeRates();
  const rows = c.rows.sort((a, b) => a.from - b.from).map((r) => [dshort(r.from), dshort(r.to), hhmm(r.dur / HR), r.fac, hhmm(r.counted / HR), r.cat, r.e.description || ""]);
  return h("div", { class: "rep" }, letterhead("LAYTIME COMPUTATION", `${vesselOf(nm)} · Voyage ${nm.voyage_no || ""} · Shipment ${nm.shipment_no}`),
    h("div", { class: "rep-two" }, kv([["Vessel", vesselOf(nm)], ["Voyage", nm.voyage_no], ["Shipment", nm.shipment_no], ["Cargo", "Nickel ore in bulk (DSO)"], ["Quantity loaded (B/L)", `${n0(c.qty)} WMT`], ["C/P load rate", `${n0(c.rate)} WMT/day`], ["Laytime allowed", `${dhm(c.allowed)} (${n2(c.allowed)} days)`]]),
      kv([["Arrival", dt(c.arrival)], ["Notice of readiness", dt(c.nor)], ["Laytime commenced", dt(c.start)], ["Commenced loading", dt(c.commencedLoading)], ["Laytime completed", dt(c.end)], ["Vessel sailed", dt(nm.sailed_at)], ["Demurrage rate", money && c.demRate ? `USD ${n0(c.demRate)}/day` : ""]])),
    h("h4", {}, "Result"), kv([["Laytime allowed", `${dhm(c.allowed)} (${n2(c.allowed)} days)`], ["Laytime used", `${dhm(c.used)} (${n2(c.used)} days)`], [c.remaining >= 0 ? "Time saved" : "Time lost", `${dhm(Math.abs(c.remaining))} (${n2(Math.abs(c.remaining))} days)`],
      money && c.demRate ? [c.remaining >= 0 ? `Despatch earned (USD ${n0(c.despRate)}/day)` : "Demurrage payable (USD)", "USD " + n2(c.remaining >= 0 ? c.despatch : c.demurrage)] : null]),
    h("h4", {}, "Time sheet"), tbl(["From", "Until", ">Hours", ">Factor", ">Counted", "Activity", "Remarks"], rows, ["Laytime used", "", "", "", hhmm(c.used * 24), "", dhm(c.used)], "small"),
    h("h4", {}, "Draft survey"), tbl(["Report", "Survey as of", ">Loaded (WMT)", ">Truckloads"], g.all.map((r) => [r.report_no, dt(r.survey_as_of), n0(r.loaded_today_wmt), r.truckloads_today ? n0(r.truckloads_today) : ""]), ["Total", "", n0(g.toDate), n0(g.tl)], "small"),
    signs(`Resident Manager / Operations Manager\nCentury Peak Corporation`, "Agent representative", "Master, MV " + vesselOf(nm).replace(/^MV /i, "")));
}

const row = (cells) => h("tr", {}, cells.map((x) => (x instanceof Node ? x : h("td", {}, x === null || x === undefined ? "" : String(x)))));
const nowLocal = () => { const d = new Date(Date.now()); return iso(d.getTime()); };

/** Ongoing shipments: laytime to the report cut-off, with the printable daily report for each vessel */
export function dailyLaytime(root) {
  const first = ongoing()[0], cut = coverage(first || {}, ymd(Date.now()))[1];
  const date = h("input", { type: "date", value: pref("lt_date", ymd(Date.now() >= cut ? Date.now() : Date.now() - DAY)), onchange: () => { setPref("lt_date", date.value); draw(); } }), box = h("div", {});
  const draw = () => {
    const list = ongoing();
    if (!list.length) return box.replaceChildren(h("p", { class: "muted" }, "No ongoing shipments. A shipment appears here as soon as it is nominated and stays until it is completed."));
    box.replaceChildren(h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Shipment", "Vessel", "Voyage", "Laytime commenced", ">Used", ">Allowed", ">Remaining", ">Loaded (WMT)", "Projected completion", ""].map((x) => h("th", { class: x.startsWith(">") ? "r" : "" }, x.replace(/^>/, ""))))),
      h("tbody", {}, list.map((nm) => {
        const [from, to] = coverage(nm, date.value), c = compute(nm.id, to, [from, to]), g = cargo(nm.id, [from, to], to), started = !isNaN(c.start) && c.start < to;
        const days = !isNaN(ms(c.commencedLoading)) ? Math.max(0.01, (to - ms(c.commencedLoading)) / DAY) : NaN, avg = g.toDate && days ? g.toDate / days : NaN;
        return h("tr", {}, h("td", {}, nm.shipment_no), h("td", {}, vesselOf(nm)), h("td", {}, nm.voyage_no || ""), h("td", {}, isNaN(c.start) ? "Not yet" : dshort(c.start)), h("td", { class: "r" }, started ? dhm(c.used) : "—"), h("td", { class: "r" }, isNaN(c.allowed) ? "—" : dhm(c.allowed)),
          h("td", { class: "r " + (started && c.remaining < 0 ? "badtxt" : "") }, started && !isNaN(c.allowed) ? (c.remaining < 0 ? "-" : "") + dhm(Math.abs(c.remaining)) : "—"), h("td", { class: "r" }, `${n0(g.toDate)} (${(g.pct * 100).toFixed(0)}%)`),
          h("td", {}, g.balance && avg ? dshort(to + (g.balance / avg) * DAY) : g.toDate ? "Complete" : "—"), h("td", { class: "acts" }, btn("Daily report", () => printView(dailyReport(nm.id, date.value)), "primary"),
            isOM() ? btn("Complete…", () => completeDialog(nm.id, draw)) : ""));
      })))), h("p", { class: "muted small" }, "Cut-off 08:00 for 2026 shipments (07:00 from 2027). Each report covers the 24 hours before the cut-off. Laytime counts the SOF periods times their factor, like the laytime workbooks."));
  };
  root.append(card("Daily laytime", h("div", { class: "bar" }, "Report day (ends at the cut-off)", date), box)); draw();
  DB.subscribe((t) => { if (root.isConnected && ["sof_event", "draft_survey_report", "nomination"].includes(t)) draw(); });
}

/** Completed shipments: the final laytime report, ready to print */
export function completedList(root) {
  const box = h("div", {}), money = canSeeRates();
  const draw = () => {
    const list = completed();
    if (!list.length) return box.replaceChildren(h("p", { class: "muted" }, "No completed shipments yet. Complete a shipment from Daily laytime once its laytime completed time is known from the SOF."));
    const rows = list.map((nm) => ({ nm, c: compute(nm.id) }));
    const tot = rows.reduce((s, x) => ({ saved: s.saved + x.c.saved, lost: s.lost + x.c.lost, d: s.d + x.c.despatch, m: s.m + x.c.demurrage }), { saved: 0, lost: 0, d: 0, m: 0 });
    box.replaceChildren(h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Shipment", "Vessel", "Voyage", "Laytime commenced", "Laytime completed", ">Allowed (d)", ">Used (d)", ">Saved (d)", ">Lost (d)", ...(money ? [">Despatch (USD)", ">Demurrage (USD)"] : []), ""].map((x) => h("th", { class: x.startsWith(">") ? "r" : "" }, x.replace(/^>/, ""))))),
      h("tbody", {}, rows.map(({ nm, c }) => h("tr", { onclick: () => printView(finalReport(nm.id)) }, h("td", {}, nm.shipment_no), h("td", {}, vesselOf(nm)), h("td", {}, nm.voyage_no || ""), h("td", {}, dshort(c.start)), h("td", {}, dshort(c.end)),
        h("td", { class: "r" }, n2(c.allowed)), h("td", { class: "r" }, n2(c.used)), h("td", { class: "r" }, n2(c.saved)), h("td", { class: "r" }, n2(c.lost)), ...(money ? [h("td", { class: "r" }, n2(c.despatch)), h("td", { class: "r" }, n2(c.demurrage))] : []),
        h("td", { class: "acts" }, btn("Final report", (e) => { e.stopPropagation(); printView(finalReport(nm.id)); }, "primary"), isOM() ? btn("Reopen", async (e) => { e.stopPropagation(); await reopen(nm); draw(); }) : "")))),
      h("tfoot", {}, h("tr", {}, h("td", {}, "Total"), h("td", { colspan: 6 }, ""), h("td", { class: "r" }, n2(tot.saved)), h("td", { class: "r" }, n2(tot.lost)), ...(money ? [h("td", { class: "r" }, n2(tot.d)), h("td", { class: "r" }, n2(tot.m))] : []), h("td", {}, ""))))));
  };
  root.append(card("Completed shipments", box)); draw();
  DB.subscribe((t) => { if (root.isConnected && ["sof_event", "draft_survey_report", "nomination"].includes(t)) draw(); });
}

async function reopen(nm) {
  if (!(await confirmBox(`Reopen ${nm.shipment_no}? It returns to Daily laytime and its SOF, LCT trips and draft surveys can be changed again.`, "Reopen"))) return;
  const { derive } = await import("./rules.js"); await DB.save("nomination", derive("nomination", { ...nm, state: "loading" }), nm); toast("Shipment reopened");
}

/** Completion is decided by the date and time stated in the SOF (laytime completed). Only the Operations Manager. */
export function completeDialog(id, after) {
  const nm = DB.get("nomination", id), f = frame(id), mile = (k) => f.ev.find((e) => e.milestone === k)?.event_time;
  const inp = (v) => h("input", { type: "datetime-local", value: v ? iso(ms(v)) : "" });
  const start = inp(nm.laytime_start_override || mile("Laytime Commenced")), end = inp(nm.laytime_end_override || mile("Laytime Completed")), sail = inp(nm.sailed_at || mile("Vessel Sailed"));
  const dem = h("input", { type: "number", step: "any", value: nm.dem_rate_usd_day ?? "" }), pct = h("input", { type: "number", step: "any", value: nm.despatch_pct === null || nm.despatch_pct === undefined || nm.despatch_pct === "" ? 50 : +nm.despatch_pct * 100 });
  const prev = h("p", { class: "muted" }), field = (l, el) => h("label", { class: "fld" }, h("span", {}, l), el);
  const calc = () => { if (!end.value || !start.value) return void prev.replaceChildren("Enter laytime commenced and completed."); const c = compute(id, ms(end.value)); const s2 = ms(start.value); let u = 0; for (const r of c.rows) { const A = Math.max(r.from, s2), B = Math.min(r.to, ms(end.value)); if (B > A) u += (B - A) * r.fac; }
    const used = u / DAY, rem = c.allowed - used; prev.replaceChildren(`Laytime used ${dhm(used)} of ${dhm(c.allowed)} allowed: ${rem >= 0 ? "time saved" : "time lost"} ${dhm(Math.abs(rem))}.`); };
  [start, end].forEach((x) => x.addEventListener("input", calc)); calc();
  sheet(`Complete ${nm.shipment_no} · ${vesselOf(nm)}`, h("div", {}, h("p", { class: "muted" }, "Use the date and time stated in the final SOF. Once completed, the shipment moves to Completed and its SOF, LCT trips and draft surveys lock for everyone except the Operations Manager."),
    field("Laytime commenced", start), field("Laytime completed", end), field("Vessel sailed (optional)", sail), field("Demurrage rate (USD/day)", dem), field("Despatch (% of demurrage)", pct), prev),
    [{ label: "Cancel", onclick: (c) => c() }, { label: "Complete shipment", cls: "primary", onclick: async (c) => {
      if (!end.value || !start.value) return toast("Enter laytime commenced and completed", true);
      if (ms(end.value) <= ms(start.value)) return toast("Laytime completed must be after laytime commenced", true);
      const { derive } = await import("./rules.js");
      await DB.save("nomination", derive("nomination", { ...nm, state: "completed", laytime_start_override: start.value, laytime_end_override: end.value, sailed_at: sail.value || null, dem_rate_usd_day: dem.value === "" ? null : +dem.value, despatch_pct: pct.value === "" ? 0.5 : +pct.value / 100 }), nm);
      c(); toast(`${nm.shipment_no} completed`); after?.();
    } }]);
}
