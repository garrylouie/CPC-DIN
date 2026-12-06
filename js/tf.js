// Truck factor correction for production recorded with a nominal truck factor (2026: 18 WMT per truckload).
// The effective factor comes from the draft survey reports (WMT loaded ÷ truckloads). Ore tonnage is scaled by effective ÷ nominal
// wherever it is read for dashboards, planning and reports. Monthly Production entries stay as recorded. Waste is not scaled.
import * as DB from "./db.js";
const ORE = ["ore_wmt", "limonite_wmt", "saprolite_wmt", "transition_wmt", "lowgrade_wmt", "lim_pit_my_wmt", "lim_pit_sy_wmt", "lim_pit_lct_wmt", "sap_pit_my_wmt", "sap_pit_sy_wmt", "sap_pit_lct_wmt", "lim_sy_lct_wmt", "lim_my_lct_wmt", "sap_sy_lct_wmt", "sap_my_lct_wmt"];
const par = (y, k) => { const r = DB.live("plan_param").find((x) => +x.year === +y && x.key === k); return r ? +r.value : NaN; };
/** { nominal, effective, factor } for a year; factor 1 when no correction is set */
export function tfOf(y) { const n = par(y, "ore_tf_nominal"), e = par(y, "ore_tf_effective"); return { nominal: n, effective: e, factor: n > 0 && e > 0 ? e / n : 1 }; }
/** In-house production: the operator is the company itself (name CPC / Century Peak, or contractor type "In-house"). Site fuel covers in-house work only;
 *  contractors buy their own fuel, so fuel per WMT is measured against in-house tonnage. */
export function inHouse(r) { const c = DB.live("contractor").find((x) => x.id === r.operator_id); return !!c && (/^in.?house$/i.test(c.contractor_type || "") || /^(cpc|century peak)\b/i.test(c.name || "")); }
/** Monthly Production rows with ore tonnage corrected */
export function prodRows() {
  const F = {};
  return DB.live("mpd_production").map((r) => { const y = String(r.period || "").slice(0, 4), f = (F[y] ??= tfOf(y).factor);
    if (f === 1) return r; const o = { ...r }; for (const k of ORE) if (o[k] !== null && o[k] !== undefined && o[k] !== "") o[k] = +o[k] * f; return o; });
}
/** draft survey truck factor: WMT loaded ÷ truckloads, per shipment and over shipments whose reports cover at least 90% of the B/L */
export function dsrTf(year) {
  const by = {};
  for (const d of DB.live("draft_survey_report")) { if (!(+d.truckloads_today > 0)) continue; const n = DB.get("nomination", d.nomination_id); if (!n) continue;
    if (year && !String(d.survey_as_of || n.sailed_at || n.completed_at || "").startsWith(String(year))) continue;
    const o = (by[n.id] ||= { no: n.shipment_no, bl: +n.bl_qty_wmt || 0, w: 0, t: 0 }); o.w += +d.loaded_today_wmt || 0; o.t += +d.truckloads_today; }
  const L = Object.values(by).map((o) => ({ ...o, tf: o.w / o.t, full: o.bl > 0 && o.w >= 0.9 * o.bl && o.w <= 1.05 * o.bl })).sort((a, b) => String(a.no).localeCompare(String(b.no)));
  const F = L.filter((o) => o.full), w = F.reduce((a, o) => a + o.w, 0), t = F.reduce((a, o) => a + o.t, 0);
  return { list: L, tf: t ? w / t : NaN, n: F.length };
}
/** Completed shipments spread over the months they were actually loaded: each B/L is allocated by the dates of its draft survey reports
 *  (falls back to the sail / completion date when a shipment has none). Returns [{ n, p: "YYYY-MM", wmt, last: true on the month loading ended, dated }] */
export function shipAlloc() {
  const by = {}; for (const d of DB.live("draft_survey_report")) { const p = String(d.survey_as_of || "").slice(0, 7), w = +d.loaded_today_wmt || 0; if (p.length === 7 && w > 0) ((by[d.nomination_id] ||= {})[p] = (by[d.nomination_id][p] || 0) + w); }
  const out = [];
  for (const n of DB.live("nomination")) { if (n.state !== "completed" || !(+n.bl_qty_wmt > 0)) continue; const m = by[n.id], bl = +n.bl_qty_wmt;
    if (m) { const tot = Object.values(m).reduce((a, x) => a + x, 0), ps = Object.keys(m).sort(); ps.forEach((p, i) => out.push({ n, p, wmt: (bl * m[p]) / tot, last: i === ps.length - 1, dated: true })); }
    else { const p = String(n.sailed_at || n.completed_at || "").slice(0, 7); if (p.length === 7) out.push({ n, p, wmt: bl, last: true, dated: !!n.sailed_at }); } }
  return out;
}
/** ore hauled straight from the pit to the LCT (direct barging), per Monthly Production row, corrected like the rest of the ore */
export const directOf = (r) => (+r.lim_pit_lct_wmt || 0) + (+r.sap_pit_lct_wmt || 0);
