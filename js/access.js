// Module access on this device: None / View / Edit per module, as the server gave it at the last sign-in (kept for offline use).
// The server enforces the same rule (migration 034); this only hides or locks screens so people are not offered what the server will refuse.
export const MODULES = [["production", "Material Movement"], ["equipment", "Equipment"], ["shipping", "Shipping"], ["supply", "Supply Chain"], ["manpower", "Manpower"], ["planning", "Planning"], ["master", "Master Data"]];
export const LEVELS = [["none", "No Access"], ["view", "View"], ["edit", "Edit"]];
const TM = {
  production: ["trip_ticket", "ticket_booklet", "mpd_production", "shift_lineup", "shift_log", "shift_lock", "reclaim_instruction", "rain_log"],
  equipment: ["unit_status", "smr_reading", "work_order", "pm_extension", "bh_shift_log", "eur"],
  shipping: ["nomination", "draft_survey_report", "lct_trip", "lct_trip_load", "nomination_eta", "shift_attendance", "turnover_report", "sof_event", "vessel_position", "craft_deployment", "craft_sof", "craft_rob", "craft_engine_log"],
  supply: ["fuel_move", "fuel_dip", "fuel_txn"],
  planning: ["plan_activity", "plan_budget", "plan_cost", "plan_param", "plan_target", "mine_block"],
  manpower: ["hr_person", "hr_leave_credit", "hr_attendance", "hr_ot", "hr_leave", "hr_cutoff", "hr_headcount", "hr_compliance", "hr_incident", "hr_appraisal", "hr_op_hours", "shift_day", "safety_monthly"] };
const T2M = {}; for (const [m, ts] of Object.entries(TM)) for (const t of ts) T2M[t] = m;
/** the module a table belongs to; registers count as Master Data */
export const moduleOf = (t) => T2M[t] || "master";
/** sidebar routes → module */
export const ROUTE_MODULE = { production: "production", equipment: "equipment", smd: "shipping", scm: "supply", manpower: "manpower", plan: "planning" };
const AK = "cpcdin_access";
/** top management: dashboards only, never data entry (the server caps these roles at View too, migration 038) */
export const TOP = ["gm", "president"];
const myRole = () => localStorage.getItem("cpcdin_role");
export const isTop = () => TOP.includes(myRole());
/** a phone-sized screen (the sidebar becomes a drawer below 760 px) */
export const isMobile = () => typeof matchMedia === "function" && matchMedia("(max-width: 759px)").matches;
/** what the screens offer: "dash" = dashboards only (the President everywhere; everyone but encoders on a phone),
 *  "entry" = data entry only (encoders on a phone), "full" = everything the module access allows (the General Manager sees all of it, view only) */
export const mode = () => (myRole() === "president" || (isMobile() && myRole() !== "encoder") ? "dash" : isMobile() ? "entry" : "full");
export const dashOnly = () => mode() === "dash";
export const entryOnly = () => mode() === "entry";
export const defaults = (role) => Object.fromEntries(MODULES.map(([m]) => [m, !role ? "none" : role === "viewer" || TOP.includes(role) ? "view" : "edit"]));
export function current() {
  const role = localStorage.getItem("cpcdin_role");
  if (role === "admin") return defaults("admin");
  let a = null; try { a = JSON.parse(localStorage.getItem(AK) || "null"); } catch {}
  const out = { ...defaults(role), ...(a || {}) }; if (TOP.includes(role)) for (const m in out) if (out[m] === "edit") out[m] = "view"; return out;
}
export const keep = (a) => (a ? localStorage.setItem(AK, JSON.stringify(a)) : localStorage.removeItem(AK));
export const level = (m) => current()[m] || "none";
export const canView = (m) => level(m) !== "none";
export const canEdit = (m) => level(m) === "edit";
export const canWriteTable = (t) => canEdit(moduleOf(t));
