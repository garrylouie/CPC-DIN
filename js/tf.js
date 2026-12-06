// Truck factor correction for production recorded with a nominal truck factor (2026: 18 WMT per truckload).
// The effective factor comes from the draft survey reports (WMT loaded ÷ truckloads). Ore tonnage is scaled by effective ÷ nominal
// wherever it is read for dashboards, planning and reports. Monthly Production entries stay as recorded. Waste is not scaled.
import * as DB from "./db.js";
const ORE = ["ore_wmt", "limonite_wmt", "saprolite_wmt", "transition_wmt", "lowgrade_wmt"];
const par = (y, k) => { const r = DB.live("plan_param").find((x) => +x.year === +y && x.key === k); return r ? +r.value : NaN; };
/** { nominal, effective, factor } for a year; factor 1 when no correction is set */
export function tfOf(y) { const n = par(y, "ore_tf_nominal"), e = par(y, "ore_tf_effective"); return { nominal: n, effective: e, factor: n > 0 && e > 0 ? e / n : 1 }; }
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
