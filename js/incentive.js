// Driver hauling incentive: shift windows, rate lookup and the per-driver summary. Rates are visible to admin, HRA Head, OM and RMM only (also enforced on the server).
import * as DB from "./db.js";
import * as Auth from "./auth.js";

export const RATE_ROLES = ["admin", "hra_head", "om", "rmm"];
export const canSeeRates = () => RATE_ROLES.includes(Auth.role());
export const canApproveLate = () => ["admin", "om"].includes(Auth.role());

// [start, end] per shift; an end of 24:00 or past it runs into the next calendar day, which still counts on the shift date
const WIN = { "2 x 8-hr": { day: ["07:00", "16:00"], night: ["16:00", "24:00"] }, "1 long shift": { long: ["07:00", "22:00"] }, "2 x 12-hr": { day: ["07:00", "19:00"], night: ["19:00", "31:00"] } };
/** the scheme recorded for that exact day (Daily shift scheme), or null when nobody recorded it */
export const schemeOn = (date) => DB.live("shift_day").find((s) => s.shift_date === date)?.scheme || null;
export const shiftsOf = (scheme) => Object.keys(WIN[scheme] || {});
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** latest allowed receipt time ("YYYY-MM-DDTHH:MM") for a ticket, or null when no schedule covers it */
export function shiftEnd(date, shift) {
  const w = WIN[schemeOn(date)]?.[shift]; if (!w) return null;
  const [hh, mm] = w[1].split(":").map(Number);
  return `${addDays(date, Math.floor(hh / 24))}T${String(hh % 24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
export const isLate = (t) => { const e = t.time_received && shiftEnd(t.prod_date, t.shift); return !!e && String(t.time_received).slice(0, 16) > e; };
/** received tickets that cannot be checked (no scheme that day) or came in after the shift end */
export function lateList(from, to) {
  return DB.live("trip_ticket").filter((t) => t.ticket_state === "received" && t.prod_date >= from && t.prod_date <= to)
    .map((t) => ({ t, end: shiftEnd(t.prod_date, t.shift), scheme: schemeOn(t.prod_date) }))
    .filter((x) => !x.scheme || !x.end || String(x.t.time_received || "").slice(0, 16) > x.end)
    .sort((a, b) => a.t.prod_date.localeCompare(b.t.prod_date) || a.t.ticket_no - b.t.ticket_no);
}

/** rate in force on a date: a row for the route wins, else a row for its class; the latest "Effective from" on or before the date */
export function rateFor(route, date) {
  const ok = (r) => r.active !== false && r.rate_php != null && r.rate_php !== "" && (!r.effective_from || r.effective_from <= date);
  const pick = (xs) => xs.filter(ok).sort((a, b) => String(b.effective_from || "").localeCompare(String(a.effective_from || "")))[0] || null;
  const all = DB.live("hauling_incentive");
  return pick(all.filter((r) => r.haul_route_id === route.id)) || (route.haul_class ? pick(all.filter((r) => !r.haul_route_id && r.haul_class === route.haul_class)) : null);
}

/** per-driver totals for tickets dated from..to (shift date), plus the tickets that do not count and why */
export function summary(from, to) {
  const by = {}, issues = [];
  for (const t of DB.live("trip_ticket")) {
    if (t.ticket_state === "void" || !t.prod_date || t.prod_date < from || t.prod_date > to) continue;
    const no = (why) => issues.push({ t, why });
    const route = DB.get("haul_route", t.haul_route_id);
    if (!t.driver_id) { no("No driver"); continue; }
    if (!route) { no("No haul route"); continue; }
    if (t.ticket_state !== "received") { no("Not received"); continue; }
    if (!schemeOn(t.prod_date)) { no(`No shift scheme recorded for ${t.prod_date}`); continue; }
    if (isLate(t) && !t.late_ok) { no("Received after shift end, waiting for OM approval"); continue; }
    if (!route.haul_class) { no(`Route ${route.route || route.source} has no distance`); continue; }
    const rate = rateFor(route, t.prod_date);
    const d = (by[t.driver_id] ||= { driver_id: t.driver_id, long: 0, short: 0, amount: 0, norate: 0 });
    d[route.haul_class === "Long haul" ? "long" : "short"]++;
    if (rate) d.amount += +rate.rate_php; else { d.norate++; no(`No rate for ${route.route || route.haul_class}`); }
  }
  return { rows: Object.values(by), issues };
}
