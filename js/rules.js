// Data-entry rules. One set, used by the entry forms and by Excel import, so a row is accepted or refused the same way everywhere.
import { SCHEMA } from "./schema.js";
import { S as SC } from "./fields.js";
import * as DB from "./db.js";
import { isNum, validDate, validPeriod, today } from "./util.js";
import { isLate, schemeOn, shiftsOf, canApproveLate } from "./incentive.js";
import * as Auth from "./auth.js";
export const isOM = () => ["admin", "om"].includes(Auth.role());
export const nomDone = (id) => DB.get("nomination", id)?.state === "completed";
const empty = (v) => v == null || v === "";
export const labelOf = (t, row) => (row ? String(row[SCHEMA[t].label] ?? "") : "");

export function baseErrors(t, v) {
  const e = {};
  for (const f of SC(t).fields) {
    const x = v[f.n];
    if (empty(x)) { if (f.req && f.t !== "bool") e[f.n] = "Required"; continue; }
    if (f.t === "num" || f.t === "int") {
      if (!isNum(x)) { e[f.n] = "Enter a number"; continue; }
      const n = +x;
      if (f.t === "int" && !Number.isInteger(n)) e[f.n] = "Whole number only";
      else if (f.min != null && n < f.min) e[f.n] = `Must be at least ${f.min}`;
      else if (f.max != null && n > f.max) e[f.n] = `Must be at most ${f.max}`;
    } else if (f.t === "date" && !validDate(x)) e[f.n] = "Use a valid date";
    else if (f.t === "sel" && !f.opts.includes(x)) e[f.n] = "Not a valid choice";
    else if (f.t === "ref" && !DB.get(f.ref, x)) e[f.n] = "Not found";
  }
  return e;
}
/** same natural key as another live row? */
function dup(t, v, self) {
  const u = SCHEMA[t].uniq; if (!u.length) return null;
  const key = (r) => u.map((k) => String(r[k] ?? "").trim().toLowerCase()).join("|");
  const k = key(v); if (!k.replace(/\|/g, "")) return null;
  return DB.live(t).find((r) => r.id !== self?.id && key(r) === k) || null;
}
const sum = (v, ks) => ks.reduce((s, k) => s + (isNum(v[k]) ? +v[k] : 0), 0);
const CLASSES = ["limonite_wmt", "transition_wmt", "saprolite_wmt", "lowgrade_wmt"];
const factor = (v) => {
  const tr = DB.get("equipment_unit", v.truck_id); if (!tr?.model) return null;
  const rt = DB.get("haul_route", v.haul_route_id);
  const src = rt?.source_kind || (!empty(v.block_id) ? "Mining area" : null);   // the route's source decides the factor: 18 WMT from a mining area or Mine Yard, 22 from Pier Stockyard
  const cls = (f) => { const c = f.truck_class.trim().toLowerCase(); return c === tr.model.trim().toLowerCase() || (c === "dt" && tr.equip_type === "dump_truck"); };
  return DB.live("truck_factor").find((f) => f.active !== false && cls(f) && f.material === v.material && (!src || !f.source || f.source === src)) || null;
};

/** fill what can be worked out, so the encoder keys less */
/** litres in a tank at a sounding (or ullage) in cm: calibration table first, else the tank's shape */
export function tankVolume(tk, cm) {
  if (!tk || !isNum(cm)) return NaN;
  const cal = DB.live("craft_tank_cal").filter((r) => r.tank_id === tk.id && isNum(r.level_cm) && isNum(r.volume_l)).sort((a, b) => a.level_cm - b.level_cm);
  const H = +tk.height_m || +tk.diameter_m || 0, lvl = tk.basis === "Ullage" ? H * 100 - cm : cm;
  if (cal.length >= 2) { if (lvl <= cal[0].level_cm) return cal[0].volume_l; const L = cal.at(-1); if (lvl >= L.level_cm) return L.volume_l;
    const i = cal.findIndex((r) => r.level_cm >= lvl), a = cal[i - 1], b = cal[i]; return a.volume_l + ((lvl - a.level_cm) / (b.level_cm - a.level_cm)) * (b.volume_l - a.volume_l); }
  const hgt = Math.max(0, lvl / 100);
  if (tk.shape === "Rectangular" && +tk.length_m && +tk.width_m) return tk.length_m * tk.width_m * Math.min(hgt, +tk.height_m || hgt) * 1000;
  if (tk.shape === "Vertical cylinder" && +tk.diameter_m) return Math.PI * (tk.diameter_m / 2) ** 2 * Math.min(hgt, +tk.height_m || hgt) * 1000;
  if (tk.shape === "Horizontal cylinder" && +tk.diameter_m && +tk.length_m) { const r = tk.diameter_m / 2, x = Math.min(hgt, 2 * r); return (r * r * Math.acos((r - x) / r) - (r - x) * Math.sqrt(Math.max(0, 2 * r * x - x * x))) * tk.length_m * 1000; }
  return NaN;
}
export function derive(t, v) {
  const o = { ...v };
  if (t === "craft_rob" && isNum(o.level_cm) && !isNum(o.rob_l)) { const v2 = tankVolume(DB.get("craft_tank", o.tank_id), +o.level_cm); if (isNum(v2)) o.rob_l = Math.round(v2); }
  if (t === "craft_engine_log" && isNum(o.hm_start) && isNum(o.hm_end) && !isNum(o.running_h) && +o.hm_end >= +o.hm_start) o.running_h = Math.round((o.hm_end - o.hm_start) * 100) / 100;
  if (t === "trip_ticket") {
    if (empty(o.booklet_id) && isNum(o.ticket_no)) { const b = DB.live("ticket_booklet").find((x) => +o.ticket_no >= x.series_from && +o.ticket_no <= x.series_to); if (b) o.booklet_id = b.id; }
    const rt = DB.get("haul_route", o.haul_route_id);
    if (rt) {
      if (rt.material) o.material = rt.material;
      if (rt.source_kind === "Mining area" && empty(o.block_id)) { const a = DB.live("mining_area").find((m) => m.code === rt.source); if (a) o.block_id = a.id; }
    }
    o.late_receipt = isLate(o);
    const blk = DB.get("mining_area", o.block_id);
    if (empty(o.ore_class) && o.material === "ore" && blk?.ore_class) o.ore_class = blk.ore_class;
    const f = factor(o);
    if (f) { if (empty(o.wmt) && f.wmt != null) o.wmt = f.wmt; if (empty(o.bcm) && f.bcm != null) o.bcm = f.bcm; }
    if (o.ticket_state === "loaded" && !empty(o.time_received)) o.ticket_state = "received";
  }
  if (t === "haul_route" && !empty(o.source) && !empty(o.destination)) o.route = `${o.source} \u2192 ${o.destination}` + (o.activity === "Compositing" ? " (compositing)" : "");
  if (t === "haul_route" && isNum(o.distance_km)) o.haul_class = +o.distance_km > 3 ? "Long haul" : "Short haul";   // Long haul > 3 km, Short haul <= 3 km
  if (t === "hauling_incentive") { const r = DB.get("haul_route", o.haul_route_id); if (r?.haul_class) o.haul_class = r.haul_class; }
  if (t === "nomination") {
    const was = DB.get("nomination", o.id)?.state === "completed";
    o.day_cutoff ||= +String(o.eta || o.nomination_date || "").slice(0, 4) >= 2027 ? "07:00" : "08:00";   // 2026 reports cut off at 08:00, from 2027 at 07:00
    if (o.state === "completed" && !was && isOM()) { o.completed_by ||= Auth.session()?.user?.email || "OM"; o.completed_at ||= new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16); }
    if (o.state !== "completed") { o.completed_by = null; o.completed_at = null; }
  }
  if (t === "sof_event" && !isNum(o.factor)) { const c = DB.get("activity_category", o.category_id); if (c && c.default_factor != null) o.factor = c.default_factor; }
  if (t === "lct_trip" && empty(o.trip_date) && o.loading_start) o.trip_date = String(o.loading_start).slice(0, 10);
  if (t === "mpd_production") {      // limonite and saprolite add up from the pit routes when given
    const L = ["lim_pit_my_wmt", "lim_pit_sy_wmt", "lim_pit_lct_wmt"], S = ["sap_pit_my_wmt", "sap_pit_sy_wmt", "sap_pit_lct_wmt"];
    if (L.some((k) => isNum(o[k])) && empty(o.limonite_wmt)) o.limonite_wmt = sum(o, L);
    if (S.some((k) => isNum(o[k])) && empty(o.saprolite_wmt)) o.saprolite_wmt = sum(o, S);
  }
  if (t === "mpd_production" && CLASSES.some((k) => isNum(o[k])) && empty(o.ore_wmt)) o.ore_wmt = sum(o, CLASSES);
  return o;
}
/** business rules beyond type and range checks. Returns { field: message } */
export function check(t, v, self) {
  const e = baseErrors(t, v);
  if (SCHEMA[t].uniq.length && !Object.keys(e).length) { const d = dup(t, v, self); if (d) e[SCHEMA[t].uniq[0]] = "Already exists" + (t === "trip_ticket" ? ` (ticket ${v.ticket_no})` : ""); }
  if (t === "ticket_booklet") {
    if (!e.series_to && !e.series_from && +v.series_to < +v.series_from) e.series_to = "Must not be below the first number";
    if (!Object.keys(e).length) {
      const o = DB.live(t).find((b) => b.id !== self?.id && +v.series_from <= b.series_to && +v.series_to >= b.series_from);
      if (o) e.series_from = `Overlaps booklet ${o.booklet_no} (${o.series_from}–${o.series_to})`;
    }
    if (v.date_issued && v.date_returned && v.date_returned < v.date_issued) e.date_returned = "Returned before it was issued";
  }
  if (t === "trip_ticket") {
    if (!e.prod_date && v.prod_date > today()) e.prod_date = "Date is in the future";
    const b = DB.get("ticket_booklet", v.booklet_id);
    if (b && !e.ticket_no && (+v.ticket_no < b.series_from || +v.ticket_no > b.series_to)) e.ticket_no = `Outside booklet ${b.booklet_no} (${b.series_from}–${b.series_to})`;
    const tr = DB.get("equipment_unit", v.truck_id); if (tr && tr.equip_type !== "dump_truck") e.truck_id = "Not a dump truck";
    const ld = DB.get("equipment_unit", v.loader_id); if (ld && !["excavator", "loader"].includes(ld.equip_type)) e.loader_id = "Not a loader or excavator";
    const sc = v.prod_date && schemeOn(v.prod_date);
    if (sc && !e.shift && !shiftsOf(sc).includes(v.shift)) e.shift = `The shift schedule on this date is ${sc}: use ${shiftsOf(sc).join(" or ")}`;
    if (!!v.late_ok !== !!self?.late_ok && !canApproveLate()) e.late_ok = "Only the Operations Manager or an admin can approve a late receipt";
    const rt = DB.get("haul_route", v.haul_route_id);
    if (rt && rt.source_kind === "Mining area" && !empty(v.block_id)) { const a = DB.get("mining_area", v.block_id); if (a && a.code !== rt.source) e.block_id = `The route starts at ${rt.source}`; }
    if (v.ticket_state === "void") { if (empty(v.void_reason)) e.void_reason = "Say why it was voided"; }
    else {
      if (empty(v.haul_route_id)) e.haul_route_id = "Choose the haul route";
      if (empty(v.driver_id)) e.driver_id = "Choose the driver";
      if (empty(v.wmt) && !e.wmt) e.wmt = "Enter WMT (or set the truck class and factor)";
      if (!rt && empty(v.dest_pile_id) && empty(v.dest_dump_id)) e.dest_pile_id = "Give a stock pile or a dump";
      if (!empty(v.dest_pile_id) && !empty(v.dest_dump_id)) e.dest_dump_id = "Only one destination";
      if (v.material === "ore" && empty(v.dest_pile_id) && !empty(v.dest_dump_id)) e.dest_dump_id = "Ore goes to a stock pile";
      if (v.material !== "ore" && !empty(v.dest_pile_id)) e.dest_pile_id = "Only ore goes to a stock pile";
    }
    if (v.time_loaded && v.time_received && v.time_received < v.time_loaded) e.time_received = "Received before it was loaded";
  }
  if (t === "haul_route" && !Object.keys(e).length) {
    const k = (r) => [r.activity, r.source_kind, r.source, r.material, r.dest_kind, r.destination].map((x) => String(x ?? "").trim().toLowerCase()).join("|");
    if (DB.live(t).some((r) => r.id !== self?.id && k(r) === k(v))) e.destination = "This route already exists";
  }
  if (t === "hauling_incentive") {
    const r = DB.get("haul_route", v.haul_route_id); if (r?.haul_class && v.haul_class && r.haul_class !== v.haul_class) e.haul_route_id = `That route is ${r.haul_class}`;
  }
  if (t === "nomination" && (v.state === "completed") !== (self?.state === "completed") && !isOM()) e.state = "Only the Operations Manager can mark a shipment completed or reopen it";
  if (["sof_event", "lct_trip", "draft_survey_report"].includes(t) && (nomDone(v.nomination_id) || nomDone(self?.nomination_id)) && !isOM()) e.nomination_id = "This shipment is completed: only the Operations Manager can change it";
  if (t === "sof_event") {
    if (v.event_end && v.event_time && String(v.event_end) < String(v.event_time)) e.event_end = "Ends before it starts";
    const c = DB.get("activity_category", v.category_id);
    if (c && isNum(v.factor) && c.default_factor != null && +v.factor !== +c.default_factor && empty(v.factor_change_reason)) e.factor_change_reason = `Say why the factor is not ${c.default_factor}`;
    if (!e.event_time && v.event_time && String(v.event_time).slice(0, 10) > today()) e.event_time = "Time is in the future";
    const sibs = DB.live("sof_event").filter((r) => r.id !== self?.id && r.id !== v.id && r.nomination_id === v.nomination_id);
    if (["Laytime Commenced", "Laytime Completed"].includes(v.milestone) && sibs.some((r) => r.milestone === v.milestone)) e.milestone = `This shipment already has a ${v.milestone} event. Only one is allowed: change or delete the other one first.`;
    if (v.event_time && v.event_end && !e.event_end) {
      const hit = sibs.find((r) => r.event_time && r.event_end && String(r.event_time).slice(0, 16) < String(v.event_end).slice(0, 16) && String(v.event_time).slice(0, 16) < String(r.event_end).slice(0, 16));
      if (hit) e.event_end = `Overlaps another period: ${String(hit.event_time).slice(0, 16).replace("T", " ")} to ${String(hit.event_end).slice(11, 16)} (${String(hit.description || "").slice(0, 40)}). Periods must not overlap.`;
    }
  }
  if (["craft_sof", "craft_rob", "craft_engine_log"].includes(t)) {
    const dp = DB.get("craft_deployment", v.deployment_id), cid = dp?.craft_id;
    if (t === "craft_rob" && v.tank_id && DB.get("craft_tank", v.tank_id)?.craft_id !== cid) e.tank_id = "This tank is not on this craft";
    if (t === "craft_rob" && !isNum(v.level_cm) && !isNum(v.rob_l)) e.rob_l = "Enter the sounding (cm) or the ROB in litres";
    if (t === "craft_rob" && isNum(v.level_cm) && !isNum(v.rob_l)) e.level_cm = "No calibration table or tank dimensions for this tank: enter the ROB in litres";
    if (t === "craft_engine_log" && v.engine_id && DB.get("craft_engine", v.engine_id)?.craft_id !== cid) e.engine_id = "This engine is not on this craft";
    if (t === "craft_engine_log" && isNum(v.hm_start) && isNum(v.hm_end) && +v.hm_end < +v.hm_start) e.hm_end = "Lower than the start reading";
    if (t === "craft_engine_log" && isNum(v.running_h) && +v.running_h > 24) e.running_h = "More than 24 hours in a day";
    if (t === "craft_sof") {
      if (v.event_end && v.event_time && String(v.event_end) < String(v.event_time)) e.event_end = "Ends before it starts";
      const names = DB.live("craft_engine").filter((x) => x.craft_id === cid).map((x) => x.name), bad = String(v.engines || "").split(",").map((x) => x.trim()).filter(Boolean).filter((x) => !names.some((n) => n.toLowerCase() === x.toLowerCase()));
      if (bad.length) e.engines = `Not an engine of this craft: ${bad.join(", ")}. Engines: ${names.join(", ") || "none enrolled"}`;
      if (v.event_time && v.event_end && !e.event_end) { const hit = DB.live("craft_sof").find((r) => r.id !== self?.id && r.id !== v.id && r.deployment_id === v.deployment_id && r.event_end && String(r.event_time).slice(0, 16) < String(v.event_end).slice(0, 16) && String(v.event_time).slice(0, 16) < String(r.event_end).slice(0, 16));
        if (hit) e.event_end = `Overlaps ${String(hit.event_time).slice(0, 16).replace("T", " ")} to ${String(hit.event_end).slice(11, 16)} (${String(hit.description || hit.category || "").slice(0, 40)})`; }
    }
  }
  if (t === "lct_trip") {
    const seq = ["arrival_causeway", "loading_start", "loading_end", "departure_causeway", "alongside_mv", "unloading_start", "unloading_end", "cast_off", "return_arrival"];
    let prev = null;
    for (const k of seq) { if (empty(v[k])) continue; if (prev && String(v[k]) < String(v[prev])) { e[k] = `Before ${SCHEMA[t].fields.find((f) => f.n === prev)?.l || prev}`; break; } prev = k; }
    if (!empty(v.trip_ticket_no) && DB.live(t).some((r) => r.id !== self?.id && r.nomination_id === v.nomination_id && String(r.trip_ticket_no).trim() === String(v.trip_ticket_no).trim())) e.trip_ticket_no = "Already used for this shipment";
  }
  if (t === "draft_survey_report") {
    if (isNum(v.report_no) && DB.live(t).some((r) => r.id !== self?.id && r.nomination_id === v.nomination_id && +r.report_no === +v.report_no)) e.report_no = "Report number already used for this shipment";
  }
  if (t === "mpd_production") {
    if (!e.period && !validPeriod(v.period)) e.period = "Use YYYY-MM, for example 2026-03";
    if (!empty(v.area_id) && !empty(v.tenement_id)) e.tenement_id = "Give a mining area or a tenement, not both";
    const cls = sum(v, CLASSES);
    if (!e.ore_wmt && cls > 0 && isNum(v.ore_wmt) && Math.abs(+v.ore_wmt - cls) > 0.01 * Math.max(cls, 1)) e.ore_wmt = `Does not match the classes (${Math.round(cls).toLocaleString()})`;
    if (![v.ore_wmt, v.waste_wmt, v.topsoil_wmt].some(isNum) && cls === 0) e.ore_wmt = "Enter ore, waste or topsoil";
    for (const [tot, parts, lab] of [["limonite_wmt", ["lim_pit_my_wmt", "lim_pit_sy_wmt", "lim_pit_lct_wmt"], "limonite"], ["saprolite_wmt", ["sap_pit_my_wmt", "sap_pit_sy_wmt", "sap_pit_lct_wmt"], "saprolite"]]) {
      const s = sum(v, parts); if (!e[tot] && parts.some((k) => isNum(v[k])) && isNum(v[tot]) && Math.abs(+v[tot] - s) > 0.5) e[tot] = `Does not match the ${lab} pit routes (${Math.round(s).toLocaleString()})`;
    }
  }
  return e;
}
