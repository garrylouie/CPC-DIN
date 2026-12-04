// Incentives: drivers per trip (by haul route), loading and receiving operators per hour (EUR hour-meter hours × rate, shared over their tickets).
// Rates are visible to admin, HRA Head, OM and RMM only (also enforced on the server). Amounts are worked out on screen, never stored on a ticket.
import * as DB from "./db.js";
import * as Auth from "./auth.js";

export const RATE_ROLES = ["admin", "hra_head", "om", "rmm"];
export const canSeeRates = () => RATE_ROLES.includes(Auth.role());
export const canApproveLate = () => ["admin", "om"].includes(Auth.role());

/** the shift type recorded for that day (HRA → Daily shift scheme), or null */
export const shiftTypeOn = (date) => (date ? DB.live("shift_day").find((s) => s.shift_date === date)?.shift_type_id || null : null);
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** latest allowed receipt time ("YYYY-MM-DDTHH:MM") for a ticket: the shift's end, on the next day when it ends at or before it starts */
export function shiftEnd(date, shiftId) {
  const s = DB.get("shift_slot", shiftId); if (!s || !date || !s.ends) return null;
  return `${String(s.ends) <= String(s.starts) ? addDays(date, 1) : date}T${String(s.ends).slice(0, 5)}`;
}
export const isLate = (t) => { const e = t.time_received && shiftEnd(t.prod_date, t.shift_id); return !!e && String(t.time_received).slice(0, 16) > e; };
const shiftName = (id) => DB.get("shift_slot", id)?.name || "";
/** received tickets that cannot be checked (no shift type recorded that day) or came in after the shift end */
export function lateList(from, to) {
  return DB.live("trip_ticket").filter((t) => t.ticket_state === "received" && t.prod_date >= from && t.prod_date <= to)
    .map((t) => ({ t, end: shiftEnd(t.prod_date, t.shift_id), scheme: DB.get("shift_type", shiftTypeOn(t.prod_date))?.name || null, shift: shiftName(t.shift_id) }))
    .filter((x) => !x.scheme || !x.end || String(x.t.time_received || "").slice(0, 16) > x.end)
    .sort((a, b) => a.t.prod_date.localeCompare(b.t.prod_date) || a.t.ticket_no - b.t.ticket_no);
}

const latest = (xs, date) => xs.filter((r) => r.active !== false && (!r.effective_from || r.effective_from <= date)).sort((a, b) => String(b.effective_from || "").localeCompare(String(a.effective_from || "")))[0] || null;
/** driver rate in force on a date: a row for the route wins, else a row for its class */
export function rateFor(route, date) {
  const all = DB.live("hauling_incentive").filter((r) => r.rate_php != null && r.rate_php !== "");
  return latest(all.filter((r) => r.haul_route_id === route.id), date) || (route.haul_class ? latest(all.filter((r) => !r.haul_route_id && r.haul_class === route.haul_class), date) : null);
}
/** operator rate (PHP per hour) for a role and hauling activity on a date: a row for the activity wins, else a row with no activity */
export function opRate(role, activityId, date) {
  const all = DB.live("operator_incentive").filter((r) => r.role === role && r.rate_php_hr != null && r.rate_php_hr !== "");
  return latest(all.filter((r) => r.activity_id === activityId), date) || latest(all.filter((r) => !r.activity_id), date);
}
const counts = (t) => t && t.ticket_state === "received" && (!isLate(t) || t.late_ok);
/** a BH's hour-meter hours in a shift, from the EUR (SMR end − start of its entries) */
export const bhHours = (d, shiftId, unitId) => DB.live("eur").filter((r) => r.eur_date === d && r.shift_id === shiftId && r.unit_id === unitId).reduce((s, r) => s + (+r.smr_total || 0), 0);
/** one ticket's incentives: { haul, load, recv } in PHP (null where it cannot be worked out) */
export function ticketIncentives(t) {
  const out = { haul: null, load: null, recv: null }; if (!counts(t)) return out;
  const route = DB.get("haul_route", t.haul_route_id), r = route && rateFor(route, t.prod_date); if (r) out.haul = +r.rate_php;
  for (const [k, role, bh, op] of [["load", "Loading", "loader_id", "loader_op_id"], ["recv", "Receiving", "receiver_id", "receiver_op_id"]]) {
    if (!t[bh] || !t[op]) continue;
    const hrs = bhHours(t.prod_date, t.shift_id, t[bh]), rate = opRate(role, t.activity_id, t.prod_date); if (!rate || !hrs) continue;
    const n = DB.live("trip_ticket").filter((x) => counts(x) && x.prod_date === t.prod_date && x.shift_id === t.shift_id && x[bh] === t[bh]).length;
    out[k] = n ? (hrs * +rate.rate_php_hr) / n : null;
  }
  return out;
}

/** per-driver totals for tickets dated from..to (shift date), plus the tickets that do not count and why */
export function summary(from, to) {
  const by = {}, issues = [];
  for (const t of DB.live("trip_ticket")) {
    if (t.ticket_state === "void" || !t.prod_date || t.prod_date < from || t.prod_date > to) continue;
    const no = (why) => issues.push({ t, why });
    const route = DB.get("haul_route", t.haul_route_id);
    if (!t.driver_id) { no("No driver"); continue; }
    if (!route) { no("No haul route for this activity, source and destination"); continue; }
    if (t.ticket_state !== "received") { no("Not received"); continue; }
    if (!shiftTypeOn(t.prod_date)) { no(`No shift type recorded for ${t.prod_date}`); continue; }
    if (isLate(t) && !t.late_ok) { no("Received after shift end, waiting for OM approval"); continue; }
    if (!route.haul_class) { no(`Route ${route.route || route.source} has no distance`); continue; }
    const rate = rateFor(route, t.prod_date);
    const d = (by[t.driver_id] ||= { driver_id: t.driver_id, long: 0, short: 0, amount: 0, norate: 0 });
    d[route.haul_class === "Long haul" ? "long" : "short"]++;
    if (rate) d.amount += +rate.rate_php; else { d.norate++; no(`No rate for ${route.route || route.haul_class}`); }
  }
  return { rows: Object.values(by), issues };
}
