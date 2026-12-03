// SMD: sea crafts (LCT, tug and barge, tug boats). Each craft is enrolled in Master data (craft, engines, tanks, calibration),
// then monitored per deployment: SOF, fuel and lube ROB, and the Chief Engineer's daily engine report. Printable utilization report.
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { h, card, btn, toast, sheet, chip } from "./ui.js";
import { listView } from "./list.js";
import { formSheet } from "./forms.js";
import { derive, check, tankVolume } from "./rules.js";
import { printView, kv, tbl, letterhead, signs } from "./laytimeui.js";
import { ms, dt, dshort, n0, n2, DAY, HR, MON } from "./laytime.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);
const pad = (x) => String(x).padStart(2, "0");
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const local = (t) => { const d = new Date(t); return `${ymd(t)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const num = (x) => (x === null || x === undefined || x === "" ? NaN : +x);
const hrs = (x) => (isNaN(x) ? "—" : n2(x));

export const PRODUCTS = ["Diesel", "Engine oil", "Hydraulic oil"];
export const GROUPS = { Working: ["Loading at causeway", "Towing / sailing loaded", "Alongside MV / unloading", "Sailing empty"], "Mobilization / demobilization": ["Mobilization", "Demobilization"],
  Standby: ["Standby (weather)", "Standby (no cargo)", "Idle / anchored", "Bunkering"], Breakdown: ["Breakdown / repair"] };
const groupOf = (cat) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(cat)) || "Not classed";

export const craftOf = (dp) => DB.get("craft", dp?.craft_id);
export const depLabel = (dp) => { const c = craftOf(dp); return `${c?.name || "?"} · ${dp.ref_no || (dp.charter_from ? "from " + dp.charter_from : "deployment")}${dp.state ? " · " + dp.state : ""}`; };
const mine = (t, id) => DB.live(t).filter((r) => r.deployment_id === id);
const engines = (dp) => DB.live("craft_engine").filter((e) => e.craft_id === dp?.craft_id).sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || String(a.name).localeCompare(String(b.name)));
const tanks = (dp) => DB.live("craft_tank").filter((t) => t.craft_id === dp?.craft_id).sort((a, b) => PRODUCTS.indexOf(a.product) - PRODUCTS.indexOf(b.product) || String(a.name).localeCompare(String(b.name)));

/** the whole span of a deployment: first to last SOF time, else charter dates */
export function span(id) {
  const dp = DB.get("craft_deployment", id), ev = mine("craft_sof", id), r = mine("craft_rob", id);
  const ts = [...ev.flatMap((e) => [ms(e.event_time), ms(e.event_end)]), ...r.map((x) => ms(x.as_of))].filter((x) => !isNaN(x));
  const a = ts.length ? Math.min(...ts) : ms(dp?.charter_from + "T00:00"), b = ts.length ? Math.max(...ts) : ms(dp?.charter_to + "T23:59");
  return [a, b];
}

/** ROB readings grouped into reading sets (same time), each with litres per tank and per product */
export function robSets(id) {
  const by = new Map();
  for (const r of mine("craft_rob", id)) { const k = String(r.as_of).slice(0, 16); if (!by.has(k)) by.set(k, { t: ms(r.as_of), point: r.point, rows: [] }); const s = by.get(k); s.rows.push(r); if (r.point && r.point !== "Daily") s.point = r.point; }
  return [...by.values()].sort((a, b) => a.t - b.t);
}
/** fuel and lubes between two reading sets: opening, received, transferred, closing, consumed per product (tank by tank) */
export function between(id, A, B) {
  const sets = robSets(id), out = Object.fromEntries(PRODUCTS.map((p) => [p, { open: 0, recv: 0, xfer: 0, close: 0, used: 0, tanks: 0 }]));
  if (!A || !B || B.t <= A.t) return out;
  const tk = new Set([...A.rows, ...B.rows].map((r) => r.tank_id));
  for (const t of tk) {
    const T = DB.get("craft_tank", t), p = T?.product; if (!out[p]) continue;
    const a = A.rows.find((r) => r.tank_id === t), b = B.rows.find((r) => r.tank_id === t); if (!a || !b) continue;
    let recv = 0, xfer = 0; for (const s of sets) if (s.t > A.t && s.t <= B.t) for (const r of s.rows.filter((x) => x.tank_id === t)) { recv += num(r.received_l) || 0; xfer += num(r.transferred_l) || 0; }
    const o = out[p]; o.open += +a.rob_l || 0; o.close += +b.rob_l || 0; o.recv += recv; o.xfer += xfer; o.used += (+a.rob_l || 0) + recv - xfer - (+b.rob_l || 0); o.tanks++;
  }
  return out;
}
const setAt = (sets, point) => sets.find((s) => s.point === point);

/** SOF hours by activity inside [P0, P1], and engine hours from the SOF */
export function sofHours(id, P0, P1) {
  const cats = new Map(), eng = new Map(), rows = [];
  for (const e of mine("craft_sof", id)) {
    const a = ms(e.event_time), b = ms(e.event_end); if (isNaN(a) || isNaN(b)) { rows.push({ e, a, b, h: 0 }); continue; }
    const A = Math.max(a, P0), B = Math.min(b, P1), hh = B > A ? (B - A) / HR : 0; rows.push({ e, a, b, h: hh }); if (!hh) continue;
    const c = e.category || "Not classed"; cats.set(c, (cats.get(c) || 0) + hh);
    for (const n of String(e.engines || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) eng.set(n, (eng.get(n) || 0) + hh);
  }
  const g = Object.fromEntries([...Object.keys(GROUPS), "Not classed"].map((k) => [k, 0])); for (const [c, v] of cats) g[groupOf(c)] += v;
  return { cats, eng, g, rows: rows.sort((x, y) => x.a - y.a) };
}

/** everything the report needs for a deployment and a period */
export function utilization(id, from, to) {
  const dp = DB.get("craft_deployment", id), [s0, s1] = span(id);
  const P0 = from ? Math.max(ms(from + "T00:00"), s0) : s0, P1 = to ? Math.min(ms(to + "T23:59") + 60e3, s1) : s1;
  const cal = Math.max(0, (P1 - P0) / HR), S = sofHours(id, P0, P1), sets = robSets(id);
  const inP = sets.filter((s) => s.t >= P0 && s.t <= P1), open = [...sets].reverse().find((s) => s.t <= P0) || inP[0], close = [...inP].reverse()[0];
  const fuel = between(id, open, close);
  const phase = (a, b) => { const A = setAt(sets, a), B = setAt(sets, b); return A && B ? between(id, A, B) : null; };
  const phases = [["Mobilization", phase("Departure – port of origin", "Arrival – CPC")], ["At CPC", phase("Arrival – CPC", "Departure – CPC")], ["Demobilization", phase("Departure – CPC", "Arrival – destination")]];
  const log = mine("craft_engine_log", id).filter((r) => { const t = ms(r.log_date + "T12:00"); return t >= P0 - DAY / 2 && t <= P1 + DAY / 2; });
  const eh = new Map(); for (const r of log) eh.set(r.engine_id, (eh.get(r.engine_id) || 0) + (num(r.running_h) || 0));
  const down = S.g.Breakdown, work = S.g.Working, md = S.g["Mobilization / demobilization"], logged = Object.values(S.g).reduce((a, b) => a + b, 0);
  const days = [];
  for (let i = 1; i < inP.length + (open && open !== inP[0] ? 1 : 0); i++) {
    const list = open && open !== inP[0] ? [open, ...inP] : inP, A = list[i - 1], B = list[i]; if (!B) break;
    const u = between(id, A, B), sh = sofHours(id, A.t, B.t), d = ymd(B.t), engH = mine("craft_engine_log", id).filter((r) => r.log_date === d).reduce((s, r) => s + (num(r.running_h) || 0), 0);
    days.push({ A, B, u, sh, engH });
  }
  return { dp, craft: craftOf(dp), P0, P1, cal, S, fuel, open, close, phases, eh, log, down, work, md, logged, days, sets,
    avail: cal ? (cal - down) / cal : NaN, util: cal ? work / cal : NaN, eff: cal - down - md > 0 ? work / (cal - down - md) : NaN };
}

/** the printable Craft Utilization Report */
export function utilReport(id, from, to) {
  const U = utilization(id, from, to), c = U.craft || {}, dp = U.dp, pct = (x) => (isNaN(x) ? "—" : (x * 100).toFixed(1) + "%");
  const per = (p) => U.fuel[p], dieselUsed = per("Diesel").used, engTot = [...U.eh.values()].reduce((a, b) => a + b, 0);
  const gRows = Object.entries(U.S.g).filter(([k, v]) => v || k !== "Not classed").map(([k, v]) => [k, hrs(v), pct(U.cal ? v / U.cal : NaN)]);
  const cRows = [...U.S.cats.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, groupOf(k), hrs(v), pct(U.cal ? v / U.cal : NaN)]);
  const fRows = PRODUCTS.map((p) => { const f = per(p); return [p, n0(f.open), n0(f.recv), n0(f.xfer), n0(f.close), n0(f.used), p === "Diesel" && U.work ? n2(f.used / U.work) : "—", p === "Diesel" && engTot ? n2(f.used / engTot) : "—"]; });
  const phRows = U.phases.filter(([, v]) => v).map(([k, v]) => [k, ...PRODUCTS.map((p) => n0(v[p].used))]);
  const eRows = engines(dp).map((e) => { const log = U.eh.get(e.id) || 0, sof = U.S.eng.get(String(e.name).toLowerCase()) || 0; return [e.name, e.kind, hrs(log), hrs(sof), hrs(log - sof), log && e.id ? "" : ""]; }).map((r) => r.slice(0, 5));
  const dRows = U.days.map((d) => [dshort(d.A.t), dshort(d.B.t), hrs(d.sh.g.Working), hrs(d.sh.g.Standby), hrs(d.sh.g.Breakdown), hrs(d.sh.g["Mobilization / demobilization"]), ...PRODUCTS.map((p) => n0(d.u[p].used)), hrs(d.engH), d.engH ? n2(d.u.Diesel.used / d.engH) : "—"]);
  const sRows = U.S.rows.filter((r) => r.h || isNaN(r.b)).map((r) => [dshort(r.a), isNaN(r.b) ? "" : dshort(r.b), r.h ? hrs(r.h) : "", r.e.category || "", r.e.milestone || "", r.e.engines || "", r.e.description || ""]);
  return h("div", { class: "rep" }, letterhead("CRAFT UTILIZATION REPORT", `${c.name || ""} · ${c.craft_type || ""} · ${c.ownership || ""}${c.owner ? " (" + c.owner + ")" : ""}`),
    h("div", { class: "rep-two" }, kv([["Craft", c.name], ["Type", c.craft_type], ["Ownership", c.ownership], ["Owner / charterer", c.owner], ["Deployment", dp.ref_no], ["Port of origin", dp.port_of_origin], ["Charter period", [dp.charter_from, dp.charter_to].filter(Boolean).join(" to ")]]),
      kv([["Report period", `${dt(U.P0)} to ${dt(U.P1)}`], ["Calendar hours", hrs(U.cal)], ["Hours accounted in the SOF", `${hrs(U.logged)} (${pct(U.cal ? U.logged / U.cal : NaN)})`], ["Availability", pct(U.avail)], ["Utilization (working ÷ calendar)", pct(U.util)], ["Effective utilization", pct(U.eff)], ["Diesel consumed", `${n0(dieselUsed)} L`]])),
    h("h4", {}, "Time by group"), tbl(["Group", ">Hours", ">% of calendar"], gRows, ["Calendar", hrs(U.cal), "100%"], "small"),
    h("h4", {}, "Time by activity"), tbl(["Activity", "Group", ">Hours", ">% of calendar"], cRows, null, "small"),
    h("h4", {}, "Fuel and lubes (litres)"), tbl(["Product", ">Opening ROB", ">Received", ">Transferred out", ">Closing ROB", ">Consumed", ">L per working hour", ">L per engine hour"], fRows, null, "small"),
    h("p", { class: "muted small" }, `Opening ROB ${U.open ? dt(U.open.t) : "—"} · closing ROB ${U.close ? dt(U.close.t) : "—"}. Consumed = opening + received − transferred − closing, tank by tank.`),
    phRows.length ? [h("h4", {}, "Mobilization and demobilization consumption (litres)"), tbl(["Leg", ...PRODUCTS.map((p) => ">" + p)], phRows, null, "small")] : "",
    h("h4", {}, "Engine running hours"), tbl(["Engine", "Kind", ">Chief Engineer's report (h)", ">Per SOF (h)", ">Difference (h)"], eRows, ["Total", "", hrs(engTot), hrs([...U.S.eng.values()].reduce((a, b) => a + b, 0)), ""], "small"),
    h("h4", {}, "Daily summary"), tbl(["From", "To", ">Working (h)", ">Standby (h)", ">Breakdown (h)", ">Mob/demob (h)", ...PRODUCTS.map((p) => `>${p} (L)`), ">Engine hours", ">Diesel L/engine h"], dRows, null, "small"),
    h("h4", {}, "Statement of facts"), tbl(["From", "Until", ">Hours", "Activity", "Milestone", "Engines running", "Remarks"], sRows, null, "small"),
    h("p", { class: "muted small" }, "Availability = (calendar − breakdown) ÷ calendar. Utilization = working ÷ calendar. Effective utilization = working ÷ (calendar − breakdown − mobilization/demobilization). Working = loading at causeway, towing / sailing loaded, alongside MV / unloading, sailing empty."),
    signs());
}

/** ROB for every tank of the craft in one go */
function robSheet(dp, after) {
  const tk = tanks(dp); if (!tk.length) return toast("Enrol the craft's tanks first under Master data → SMD → Craft tanks", true);
  const last = robSets(dp.id).at(-1), at = h("input", { type: "datetime-local", value: last ? local(last.t + DAY) : local(Date.now()).slice(0, 11) + "08:00" });
  const point = h("select", {}, ["Daily", "Departure – port of origin", "Arrival – CPC", "Departure – CPC", "Arrival – destination"].map((p) => h("option", { value: p }, p)));
  const rows = tk.map((t) => ({ t, cm: h("input", { type: "number", step: "any", placeholder: t.basis === "Ullage" ? "ullage cm" : "sounding cm" }), l: h("input", { type: "number", step: "any", placeholder: "litres" }), r: h("input", { type: "number", step: "any", placeholder: "0" }), x: h("input", { type: "number", step: "any", placeholder: "0" }) }));
  for (const r of rows) r.cm.addEventListener("input", () => { const v = tankVolume(r.t, +r.cm.value); r.l.placeholder = isNaN(v) ? "litres" : `${n0(v)} L`; });
  const body = h("div", {}, h("div", { class: "form" }, h("label", { class: "fld" }, h("span", {}, "As of"), at), h("label", { class: "fld" }, h("span", {}, "Reading"), point)),
    h("p", { class: "muted small" }, "Give the sounding (or ullage) in cm and the app works out the litres from the tank's calibration table or dimensions, or type the litres directly."),
    h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Tank", "Product", "Sounding / ullage (cm)", "ROB (L)", "Received (L)", "Transferred out (L)"].map((x) => h("th", {}, x)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, r.t.name), h("td", {}, r.t.product), h("td", {}, r.cm), h("td", {}, r.l), h("td", {}, r.r), h("td", {}, r.x))))));
  sheet(`ROB · ${craftOf(dp)?.name || ""}`, body, [{ label: "Cancel", onclick: (c) => c() }, { label: "Save ROB", cls: "primary", onclick: async (c) => {
    if (!at.value) return toast("Enter the date and time", true);
    const out = []; for (const r of rows) { if (r.cm.value === "" && r.l.value === "") continue;
      const v = derive("craft_rob", { deployment_id: dp.id, as_of: at.value, point: point.value, tank_id: r.t.id, level_cm: r.cm.value === "" ? null : +r.cm.value, rob_l: r.l.value === "" ? null : +r.l.value, received_l: r.r.value === "" ? null : +r.r.value, transferred_l: r.x.value === "" ? null : +r.x.value });
      const e = check("craft_rob", v, null); const msg = Object.values(e)[0]; if (msg) return toast(`${r.t.name}: ${msg}`, true); out.push(v); }
    if (!out.length) return toast("Enter at least one tank", true);
    for (const v of out) { const ex = DB.live("craft_rob").find((x) => x.deployment_id === dp.id && x.tank_id === v.tank_id && String(x.as_of).slice(0, 16) === at.value); await DB.save("craft_rob", { ...(ex || {}), ...v }, ex || null); }
    c(); toast(`ROB saved for ${out.length} tank(s)`); after?.();
  } }]);
}

/** the Chief Engineer's daily engine report: every engine of the craft in one go */
function engineSheet(dp, after) {
  const en = engines(dp); if (!en.length) return toast("Enrol the craft's engines first under Master data → SMD → Craft engines", true);
  const logs = mine("craft_engine_log", dp.id), lastDay = logs.map((r) => r.log_date).sort().at(-1);
  const day = h("input", { type: "date", value: lastDay ? ymd(ms(lastDay + "T12:00") + DAY) : ymd(Date.now()) }), by = h("input", { type: "text", value: logs.find((r) => r.log_date === lastDay)?.reported_by || "", placeholder: "Chief Engineer" });
  const rows = en.map((e) => { const prev = logs.filter((r) => r.engine_id === e.id && num(r.hm_end) >= 0).sort((a, b) => String(b.log_date).localeCompare(String(a.log_date)))[0];
    return { e, s: h("input", { type: "number", step: "any", value: prev?.hm_end ?? "" }), f: h("input", { type: "number", step: "any" }), rh: h("input", { type: "number", step: "any", placeholder: "or hours" }), rm: h("input", { type: "text" }) }; });
  const body = h("div", {}, h("div", { class: "form" }, h("label", { class: "fld" }, h("span", {}, "Date"), day), h("label", { class: "fld" }, h("span", {}, "Reported by (Chief Engineer)"), by)),
    h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Engine", "Kind", "Hour meter start", "Hour meter end", "Running hours", "Remarks"].map((x) => h("th", {}, x)))),
      h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, r.e.name), h("td", {}, r.e.kind), h("td", {}, r.s), h("td", {}, r.f), h("td", {}, r.rh), h("td", {}, r.rm))))));
  sheet(`Engine report · ${craftOf(dp)?.name || ""}`, body, [{ label: "Cancel", onclick: (c) => c() }, { label: "Save report", cls: "primary", onclick: async (c) => {
    const out = []; for (const r of rows) { if (r.f.value === "" && r.rh.value === "") continue;
      const v = derive("craft_engine_log", { deployment_id: dp.id, log_date: day.value, engine_id: r.e.id, hm_start: r.s.value === "" ? null : +r.s.value, hm_end: r.f.value === "" ? null : +r.f.value, running_h: r.rh.value === "" ? null : +r.rh.value, reported_by: by.value || null, remarks: r.rm.value || null });
      const e = check("craft_engine_log", v, null); const msg = Object.values(e)[0]; if (msg) return toast(`${r.e.name}: ${msg}`, true); out.push(v); }
    if (!out.length) return toast("Enter at least one engine", true);
    for (const v of out) { const ex = logs.find((x) => x.engine_id === v.engine_id && x.log_date === v.log_date); await DB.save("craft_engine_log", { ...(ex || {}), ...v }, ex || null); }
    c(); toast(`Engine report saved (${out.length} engine(s))`); after?.();
  } }]);
}

/** SMD → Sea crafts */
export function craftsView(root) {
  const crafts = DB.live("craft").filter((c) => c.active !== false);
  if (!crafts.length) return root.append(card("Sea crafts", h("p", { class: "muted" }, "No craft enrolled yet. Enrol each LCT, tug and barge or tug boat under Master data → SMD → Crafts, with its engines (Craft engines), tanks (Craft tanks) and the tank calibration table.")));
  const deps = () => DB.live("craft_deployment").sort((a, b) => (a.state === "Completed") - (b.state === "Completed") || String(b.charter_from || "").localeCompare(String(a.charter_from || "")));
  const pick = h("select", { onchange: () => { setPref("craft_dep", pick.value); draw(); } });
  const fillPick = () => { const L = deps(), cur = pref("craft_dep", L[0]?.id); pick.replaceChildren(L.length ? null : h("option", { value: "" }, "No deployment yet"), ...L.map((d) => h("option", { value: d.id, selected: d.id === cur }, depLabel(d)))); };
  const newDep = () => formSheet("craft_deployment", null, { defaults: { state: "Mobilizing" }, refFilter: { craft_id: (c) => c.active !== false }, onSaved: (r) => { if (r?.id) setPref("craft_dep", r.id); fillPick(); draw(); } });
  const editDep = () => { const d = DB.get("craft_deployment", pick.value); if (d) formSheet("craft_deployment", d, { onSaved: () => { fillPick(); draw(); } }); };
  const TABS = [["craft_sof", "SOF"], ["craft_rob", "Fuel and lube ROB"], ["craft_engine_log", "Engine report"]];
  const tabs = h("div", { class: "tabs sub" }), sum = h("div", { class: "sumline" }), box = h("div", {});
  const mode = h("select", { onchange: () => { setPref("craft_rep", mode.value); per.style.display = mode.value === "period" ? "" : "none"; } }, [["all", "Whole deployment"], ["period", "Choose a period"]].map(([v, l]) => h("option", { value: v, selected: v === pref("craft_rep", "all") }, l)));
  const f = h("input", { type: "date", value: pref("craft_from", "") }), t = h("input", { type: "date", value: pref("craft_to", "") }), per = h("span", { class: "row", style: "gap:6px" }, "From", f, "to", t);
  per.style.display = mode.value === "period" ? "" : "none";
  const report = () => { const d = DB.get("craft_deployment", pick.value); if (!d) return toast("Choose a deployment", true);
    if (mode.value === "period") { if (!f.value || !t.value || t.value < f.value) return toast("Enter a valid period", true); setPref("craft_from", f.value); setPref("craft_to", t.value); }
    printView(utilReport(d.id, mode.value === "period" ? f.value : null, mode.value === "period" ? t.value : null)); };
  const summary = () => { const d = DB.get("craft_deployment", pick.value); if (!d) return sum.replaceChildren();
    const U = utilization(d.id), pct = (x) => (isNaN(x) ? "—" : (x * 100).toFixed(1) + "%");
    sum.replaceChildren(h("b", {}, `${mine("craft_sof", d.id).length} SOF event(s)`), ` · ${robSets(d.id).length} ROB reading(s) · ${new Set(mine("craft_engine_log", d.id).map((r) => r.log_date)).size} engine report(s)`,
      ` · working ${hrs(U.work)} h of ${hrs(U.cal)} h (${pct(U.util)}) · diesel used ${n0(U.fuel.Diesel.used)} L`); };
  const draw = () => {
    const d = DB.get("craft_deployment", pick.value), k = pref("craft_tab", "craft_sof");
    tabs.replaceChildren(...TABS.map(([x, l]) => h("button", { class: x === k ? "on" : "", onclick: () => { setPref("craft_tab", x); draw(); } }, l)));
    if (!d) { sum.replaceChildren(); return box.replaceChildren(h("p", { class: "muted" }, "Start a deployment for an enrolled craft with + New deployment.")); }
    summary();
    const keep = { craft_sof: ["deployment_id", "event_time"], craft_rob: ["deployment_id", "as_of", "point"], craft_engine_log: ["deployment_id", "log_date", "reported_by"] };
    const defs = { craft_sof: () => { const l = mine("craft_sof", d.id).sort((a, b) => String(b.event_time).localeCompare(String(a.event_time)))[0]; return { deployment_id: d.id, event_time: l?.event_end || l?.event_time || local(Date.now()) }; },
      craft_rob: () => ({ deployment_id: d.id, as_of: local(Date.now()).slice(0, 11) + "08:00", point: "Daily" }), craft_engine_log: () => ({ deployment_id: d.id, log_date: ymd(Date.now()) }) };
    const sorts = { craft_sof: (a, b) => String(a.event_time).localeCompare(String(b.event_time)), craft_rob: (a, b) => String(a.as_of).localeCompare(String(b.as_of)), craft_engine_log: (a, b) => String(a.log_date).localeCompare(String(b.log_date)) };
    const extra = k === "craft_rob" ? [btn("Record ROB (all tanks)", () => robSheet(d, draw), "primary")] : k === "craft_engine_log" ? [btn("Daily engine report (all engines)", () => engineSheet(d, draw), "primary")] : [];
    box.replaceChildren(listView(k, { rows: () => mine(k, d.id), sort: sorts[k], defaults: defs[k], next: true, colFilter: true, extra,
      form: { keep: keep[k], hide: ["deployment_id"], refFilter: { tank_id: (x) => x.craft_id === d.craft_id, engine_id: (x) => x.craft_id === d.craft_id } },
      imp: { note: "Deployment is matched by its deployment no.; tank and engine by name." } }));
  };
  fillPick();
  root.append(card("Sea crafts", h("div", { class: "bar" }, pick, btn("+ New deployment", newDep, "primary"), btn("Edit deployment", editDep)),
    h("div", { class: "bar" }, "Utilization report:", mode, per, btn("Print report", report, "primary")), tabs, sum, box));
  draw();
  DB.subscribe((x) => { if (root.isConnected && ["craft_sof", "craft_rob", "craft_engine_log"].includes(x)) summary(); });
}
