// Data-entry rules. One set, used by the entry forms and by Excel import, so a row is accepted or refused the same way everywhere.
import { SCHEMA } from "./schema.js";
import { S as SC } from "./fields.js";
import * as DB from "./db.js";
import { isNum, validDate, validPeriod, today } from "./util.js";
import { isLate, shiftTypeOn, canApproveLate } from "./incentive.js";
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
const lc = (x) => String(x ?? "").trim().toLowerCase();
/** truck factor for a ticket: the DT's class, the source's kind (mining area, Mine Yard, Pier Stockyard) and the material */
const factor = (v) => {
  const tr = DB.get("equipment_unit", v.truck_id); if (!tr) return null;
  const src = DB.get("haul_point", v.source_id), mat = DB.get("material", v.material_id); if (!src || !mat) return null;
  const cls = (f) => { const c = lc(f.truck_class); return c === lc(tr.model) || (c === "dt" && tr.equip_type === "dump_truck"); };
  return DB.live("truck_factor").find((f) => f.active !== false && cls(f) && lc(f.material) === lc(mat.name) && (!f.source || f.source === src.kind)) || null;
};
/** the enrolled haul route for the ticket's activity, source, destination and material */
export const routeFor = (v) => {
  const act = DB.get("hauling_activity", v.activity_id), src = DB.get("haul_point", v.source_id), dst = DB.get("haul_point", v.dest_id), mat = DB.get("material", v.material_id);
  if (!act || !src || !dst) return null;
  return DB.live("haul_route").find((r) => r.active !== false && lc(r.activity) === lc(act.name) && lc(r.source) === lc(src.name) && lc(r.destination) === lc(dst.name) && (!r.material || !mat || lc(r.material) === lc(mat.name))) || null;
};
/** fields the app fills in on a form (shown, not typed) */
export const AUTO = { trip_ticket: ["booklet_id", "shift_type_id", "wmt", "haul_route_id", "late_receipt", "encoded_by"], bh_shift_log: ["hours"], eur: ["smr_total", "km_run", "actual_hours", "source"] };
const takes = (p, mat) => { const m = String(p.materials || "").split(",").map(lc).filter(Boolean); return !m.length || !mat || m.includes(lc(mat.name)); };
/** choices that depend on other fields of the same form */
export function depFilter(t, f, v) {
  if (t === "trip_ticket") {
    const mat = DB.get("material", v.material_id);
    if (f === "shift_id" && v.shift_type_id) return (r) => r.shift_type_id === v.shift_type_id;
    if (f === "source_id") return (r) => r.role !== "Destination";
    if (f === "dest_id") return (r) => r.role !== "Source" && takes(r, mat);
    if (f === "material_type_id" && v.material_id) return (r) => r.material_id === v.material_id;
    if (f === "class_id" && (v.material_type_id || mat)) { const ty = DB.get("material_type", v.material_type_id); return (r) => (ty ? lc(r.material) === lc(ty.name) : mat && lc(mat.name) === "waste" ? lc(r.material) === "waste" : lc(r.material) !== "waste"); }
  }
  if (t === "bh_shift_log" && f === "shift_id") { const st = shiftTypeOn(v.log_date); if (st) return (r) => r.shift_type_id === st; }
  if (t === "eur" && f === "shift_id") { const st = shiftTypeOn(v.eur_date); if (st) return (r) => r.shift_type_id === st || isFlexType(r.shift_type_id); }
  return null;
}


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
    if (isNum(o.ticket_no)) { const b = DB.live("ticket_booklet").find((x) => +o.ticket_no >= x.series_from && +o.ticket_no <= x.series_to); o.booklet_id = b ? b.id : o.booklet_id || null; }
    o.shift_type_id = shiftTypeOn(o.prod_date) || o.shift_type_id || DB.get("shift_slot", o.shift_id)?.shift_type_id || null;
    o.haul_route_id = routeFor(o)?.id || null;
    const f = factor(o); o.wmt = f?.wmt ?? null;
    if (o.ticket_state === "loaded" && !empty(o.time_received)) o.ticket_state = "received";
    o.late_receipt = isLate(o);
    if (empty(o.encoded_by)) o.encoded_by = Auth.session()?.user?.email || null;
  }
  if (t === "bh_shift_log" && isNum(o.hm_start) && isNum(o.hm_end) && +o.hm_end >= +o.hm_start) o.hours = Math.round((o.hm_end - o.hm_start) * 100) / 100;
  if (t === "eur") { const keep = !empty(o.source);   // imported rows keep the workbook's totals where readings or times are missing
    const odo = ODO_T.has(DB.get("equipment_unit", o.unit_id)?.equip_type);   // odometer units give Total KM run, hour-meter units Total SMR (hrs)
    const dm = isNum(o.smr_start) && isNum(o.smr_end) && +o.smr_end >= +o.smr_start ? Math.round((o.smr_end - o.smr_start) * 100) / 100 : null;
    if (dm !== null) { o.smr_total = odo ? null : dm; o.km_run = odo ? dm : null; } else if (!keep) { o.smr_total = null; o.km_run = null; }
    const sp = span(o); if (sp) o.actual_hours = Math.round(((sp[1] - sp[0]) / 3600e3) * 100) / 100; else if (!keep) o.actual_hours = null;
    if (empty(o.location) && o.unit_id) { const p = DB.live("eur").filter((r) => r.unit_id === o.unit_id && r.id !== o.id && r.location).sort((a, b) => (span(b)?.[0] || 0) - (span(a)?.[0] || 0))[0]; if (p) o.location = p.location; } }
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
    for (const k of ["loader_id", "receiver_id"]) { const u = DB.get("equipment_unit", v[k]); if (u && !["excavator", "loader"].includes(u.equip_type)) e[k] = "Not a backhoe / loader"; }
    const st = shiftTypeOn(v.prod_date), sl = DB.get("shift_slot", v.shift_id);
    if (st && sl && sl.shift_type_id !== st && !e.shift_id) e.shift_id = `The shift type on this date is ${DB.get("shift_type", st)?.name}: choose one of its shifts`;
    const mat = DB.get("material", v.material_id), dst = DB.get("haul_point", v.dest_id), src = DB.get("haul_point", v.source_id);
    if (dst && dst.role === "Source") e.dest_id = "This place is a source only";
    else if (dst && mat && !takes(dst, mat)) e.dest_id = `${dst.name} does not receive ${mat.name.toLowerCase()}`;
    if (src && src.role === "Destination") e.source_id = "This place is a destination only";
    if (src && dst && src.id === dst.id) e.dest_id = "Same as the source";
    const ty = DB.get("material_type", v.material_type_id); if (ty && mat && ty.material_id !== mat.id) e.material_type_id = `Not a type of ${mat.name.toLowerCase()}`;
    if (v.time_loaded && v.time_received && String(v.time_received) < String(v.time_loaded)) e.time_received = "Before the time loaded";
    if (!!v.late_ok !== !!self?.late_ok && !canApproveLate()) e.late_ok = "Only the Operations Manager or an admin can approve a late receipt";
    if (v.ticket_state === "void") { if (empty(v.void_reason)) e.void_reason = "Say why it was voided"; }
    else if (empty(v.driver_id)) e.driver_id = "Choose the driver";
  }
  if (t === "bh_shift_log" && isNum(v.hm_start) && isNum(v.hm_end) && +v.hm_end < +v.hm_start) e.hm_end = "Lower than the start reading";
  if (t === "eur") Object.assign(e, eurErrors(v, self, e));
  if (t === "fuel_txn" && empty(v.source)) {           // imported 2026 rows keep what was recorded (flagged instead)
    const ty = v.txn_type, taker = !empty(v.unit_id) || !empty(v.craft_id) || !empty(v.consumer_id);
    if (["Returned (payment)", "Beginning", "Borrowed", "Adjustment"].includes(ty) && empty(v.depot_id) && !e.depot_id) e.depot_id = "Choose the depot";
    if (ty === "Issuance" && empty(v.depot_id) && empty(v.craft_id)) e.depot_id = "Choose the depot (leave it blank only for a sea craft's own use from its tank)";
    if (ty === "External issuance" && empty(v.depot_id) && empty(v.craft_id)) e.depot_id = "Choose the depot (or the sea craft it came from)";
    if (ty === "External issuance" && empty(v.consumer_id)) e.consumer_id = "Choose who received it";
    if (ty === "Delivery" && empty(v.depot_id) && empty(v.craft_id)) e.depot_id = "Choose the receiving depot (or the sea craft it went to)";
    if (ty === "Delivery" && empty(v.supplier_id)) e.supplier_id = "Choose the supplier";
    if (["Issuance", "Returned (payment)", "Borrowed"].includes(ty) && !taker) e.unit_id = "Choose the equipment, sea craft or other fuel user";
    if (ty === "Transfer") {
      if (empty(v.depot_id) && empty(v.craft_id)) e.depot_id = "Choose the depot (or the sea craft) it came from";
      else if (empty(v.depot_id) && empty(v.to_depot_id)) e.to_depot_id = "Choose the receiving depot";
      else if (!empty(v.depot_id) && empty(v.to_depot_id) && empty(v.craft_id)) e.to_depot_id = "Choose the receiving depot (or the sea craft)";
      if (!empty(v.depot_id) && v.depot_id === v.to_depot_id) e.to_depot_id = "Same as the depot it came from"; }
    if (!empty(v.txn_time) && !HM.test(String(v.txn_time))) e.txn_time = "Use hh:mm, e.g. 08:30";
    if (validDate(v.txn_date) && v.txn_date > today()) e.txn_date = "Date is in the future";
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

// ---- EUR: times are hh:mm on the shift's date; a night shift's hours after midnight fall on the next day
/** units read by odometer (km); the rest by hour meter (SMR, hours) */
export const ODO_T = new Set(["dump_truck", "service_vehicle", "motorcycle", "fuel_truck", "water_truck", "boom_truck", "hauling_vehicle"]);
/** the Flexible shift type has no fixed window: early-in and other irregular work */
export const isFlexType = (id) => /^flexible$/i.test(DB.get("shift_type", id)?.name || "");
export const isFlex = (shiftId) => isFlexType(DB.get("shift_slot", shiftId)?.shift_type_id);
export const HM = /^([01]?\d|2[0-3]):[0-5]\d$/;
const mins = (x) => { const [a, b] = String(x).split(":"); return +a * 60 + +b; };
const at = (d, m) => Date.parse(d + "T00:00:00Z") + m * 60e3;
/** [start, end] in ms for an EUR row, or null when the date or times are missing */
export function span(v) {
  if (!validDate(v.eur_date) || !HM.test(String(v.time_start || "")) || !HM.test(String(v.time_end || ""))) return null;
  const sl = DB.get("shift_slot", v.shift_id), s = mins(v.time_start), e = mins(v.time_end);
  const night = sl && HM.test(String(sl.starts)) && HM.test(String(sl.ends)) && mins(sl.ends) <= mins(sl.starts);
  const s0 = at(v.eur_date, s + (night && s < mins(sl.starts) ? 1440 : 0));
  let e0 = s0 - s * 60e3 + e * 60e3; if (e0 <= s0) e0 += 1440 * 60e3;
  return [s0, e0];
}
/** the shift's window [start, end] in ms on a date */
export function shiftSpan(d, shiftId) {
  const sl = DB.get("shift_slot", shiftId); if (!sl || !validDate(d) || !HM.test(String(sl.starts)) || !HM.test(String(sl.ends))) return null;
  const s = at(d, mins(sl.starts)); let e = at(d, mins(sl.ends)); if (e <= s) e += 1440 * 60e3; return [s, e];
}
export const fmtT = (ms) => new Date(ms).toISOString().slice(11, 16), fmtD = (ms) => new Date(ms).toISOString().slice(0, 10);
const desc = (r) => `${r.eur_date} ${r.time_start}–${r.time_end} (${DB.get("eur_activity", r.activity_id)?.name || "?"})`;
function eurErrors(v, self, e0) {
  const e = {}, old = !empty(v.source);           // imported 2026 rows: kept as they are, no sequence checks
  if (!old) { for (const [k, l] of [["shift_id", "Choose the shift"], ["smr_start", "Enter the start reading"], ["time_start", "Enter the start time"], ["smr_end", "Enter the end reading"], ["time_end", "Enter the end time"]]) if (empty(v[k]) && !e0[k]) e[k] = l; }
  if (!e0.time_start && !e.time_start && !empty(v.time_start) && !HM.test(String(v.time_start))) e.time_start = "Use hh:mm, e.g. 07:30";
  if (!e0.time_end && !e.time_end && !empty(v.time_end) && !HM.test(String(v.time_end))) e.time_end = "Use hh:mm, e.g. 16:00";
  if (!e0.eur_date && v.eur_date > today()) e.eur_date = "Date is in the future";
  if (old) return e;
  if (isNum(v.smr_start) && isNum(v.smr_end) && +v.smr_end < +v.smr_start) e.smr_end = "Lower than the start reading";
  const me = span(v); if (!me || !v.unit_id || Object.keys(e).length) return e;
  const others = DB.live("eur").filter((r) => r.unit_id === v.unit_id && r.id !== self?.id && empty(r.source)).map((r) => [r, span(r)]).filter((x) => x[1]);
  const clash = others.find(([, s]) => me[0] < s[1] && s[0] < me[1]);
  if (clash) { e.time_start = "Overlaps " + desc(clash[0]); return e; }
  const prev = others.filter(([, s]) => s[1] <= me[0]).sort((a, b) => b[1][1] - a[1][1])[0], next = others.filter(([, s]) => s[0] >= me[1]).sort((a, b) => a[1][0] - b[1][0])[0];
  if (prev && isNum(prev[0].smr_end) && isNum(v.smr_start) && +v.smr_start < +prev[0].smr_end) e.smr_start = `Below the earlier reading ${prev[0].smr_end} (${desc(prev[0])})`;
  if (next && isNum(next[0].smr_start) && isNum(v.smr_end) && +v.smr_end > +next[0].smr_start) e.smr_end = `Above the later reading ${next[0].smr_start} (${desc(next[0])})`;
  return e;
}
