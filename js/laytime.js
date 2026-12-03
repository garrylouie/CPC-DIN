// Laytime engine: counts the SOF periods (period x factor) from laytime commenced to laytime completed. Same method as each shipment's laytime workbook.
import * as DB from "./db.js";

export const DAY = 864e5, HR = 36e5;
export const ms = (s) => (s ? Date.parse(String(s).slice(0, 16).replace(" ", "T")) : NaN);
const pad = (x) => String(x).padStart(2, "0");
export const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dt = (s) => { const t = typeof s === "number" ? s : ms(s); if (isNaN(t)) return ""; const d = new Date(t); return `${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const dshort = (s) => { const t = typeof s === "number" ? s : ms(s); if (isNaN(t)) return ""; const d = new Date(t); return `${pad(d.getDate())} ${MON[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/** days -> "8d 14:04" */
export const dhm = (days) => { const m = Math.floor(Math.abs(days) * 1440 + 1e-6), d = Math.floor(m / 1440), r = m % 1440; return `${days < 0 ? "-" : ""}${d}d ${pad(Math.floor(r / 60))}:${pad(r % 60)}`; };
export const hhmm = (hours) => { const m = Math.floor(Math.abs(hours) * 60 + 1e-6); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
export const n2 = (x) => (+x || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const n4 = (x) => (+x || 0).toLocaleString(undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
export const n0 = (x) => Math.round(+x || 0).toLocaleString();

export const cutoffOf = (nm) => { const c = String(nm?.day_cutoff || "").match(/^(\d{1,2}):?(\d{2})$/); if (c) return [+c[1], +c[2]]; const y = +String(nm?.eta || nm?.nomination_date || "").slice(0, 4); return y >= 2027 ? [7, 0] : [8, 0]; };
/** the report day ends at the cut-off (08:00 for 2026, 07:00 from 2027) and covers the 24 h before it */
export const coverage = (nm, date) => { const [h, m] = cutoffOf(nm), to = ms(`${date}T${pad(h)}:${pad(m)}`); return [to - DAY, to]; };
export const catName = (id) => DB.get("activity_category", id)?.name || "";

export const eventsOf = (id) => DB.live("sof_event").filter((r) => r.nomination_id === id && r.event_time).sort((a, b) => ms(a.event_time) - ms(b.event_time) || (ms(a.event_end) || 0) - (ms(b.event_end) || 0));
const endOf = (id) => ms(eventsOf(id).find((e) => e.milestone === "Laytime Completed")?.event_time);
/** completed = the Operations Manager pressed Complete; the figures always come from the SOF */
export const ongoing = () => DB.live("nomination").filter((n) => n.state !== "completed").sort((a, b) => String(a.eta || "").localeCompare(String(b.eta || "")) || String(a.shipment_no).localeCompare(String(b.shipment_no)));
export const completed = () => DB.live("nomination").filter((n) => n.state === "completed").sort((a, b) => (endOf(b.id) || 0) - (endOf(a.id) || 0));
/** what the SOF still lacks before the shipment can be completed */
export const missing = (id) => { const ev = eventsOf(id); return ["Laytime Commenced", "Laytime Completed"].filter((k) => !ev.some((e) => e.milestone === k)); };
export const vesselOf = (nm) => DB.get("vessel", nm?.vessel_id)?.name || "";

/** start, end, allowed days for a shipment (the nomination fields win; the SOF milestones fill in) */
export function frame(id) {
  const nm = DB.get("nomination", id), ev = eventsOf(id), mile = (k) => ev.find((e) => e.milestone === k)?.event_time;
  const start = ms(mile("Laytime Commenced")), end = ms(mile("Laytime Completed"));
  const qty = +nm?.bl_qty_wmt || +nm?.stowage_plan_wmt || 0, rate = +nm?.cp_load_rate_wmt_day || 0;
  const firstLoad = ev.find((e) => /^loading$/i.test(catName(e.category_id)) && +e.factor > 0);
  return { nm, ev, start, end, allowed: rate ? qty / rate : NaN, qty, rate, arrival: ev[0]?.event_time, nor: ev.find((e) => /NOR|notice of readiness/i.test(`${e.milestone || ""} ${e.description || ""}`))?.event_time,
    sailed: mile("Vessel Sailed"), commencedLoading: mile("Commenced Loading") || firstLoad?.event_time, completedLoading: mile("Completed Loading") || mile("Laytime Completed") };
}

/** Laytime up to `asOf` (ms). window [from,to] (optional) gives the figures of one report day. */
export function compute(id, asOf, win) {
  const f = frame(id), lim = Math.min(isNaN(f.end) ? Infinity : f.end, asOf ?? Infinity), S = f.start;
  const cats = new Map(), rows = [];
  let used = 0, today = 0, elapsedToday = 0;
  for (const e of f.ev) {
    const a = ms(e.event_time), b = ms(e.event_end); if (isNaN(a) || isNaN(b)) continue;
    const fac = e.factor === null || e.factor === undefined || e.factor === "" ? 0 : +e.factor, cat = catName(e.category_id) || "(no category)";
    const A = isNaN(S) ? Infinity : a, B = Math.min(b, lim), cnt = B > A ? (B - A) * fac : 0;   // every period counts at its own factor (as in the workbooks: a can test before laytime commenced counts at 25%); nothing counts after laytime completed
    used += cnt;
    rows.push({ e, from: a, to: b, dur: b - a, fac, counted: cnt, cat });
    if (win) {
      const wa = Math.max(a, win[0]), wb = Math.min(b, win[1]); if (wb > wa) {
        const wA = isNaN(S) ? Infinity : wa, wB = Math.min(wb, lim), wc = wB > wA ? (wB - wA) * fac : 0;
        const c = cats.get(cat) || { elapsed: 0, counted: 0, fac }; c.elapsed += wb - wa; c.counted += wc; cats.set(cat, c); today += wc; elapsedToday += wb - wa;
      }
    }
  }
  const usedD = used / DAY, rem = f.allowed - usedD, rate = +f.nm?.dem_rate_usd_day || 0, pct = f.nm?.despatch_pct === null || f.nm?.despatch_pct === undefined || f.nm?.despatch_pct === "" ? 0.5 : +f.nm.despatch_pct;
  return { ...f, rows, used: usedD, remaining: rem, saved: Math.max(0, rem), lost: Math.max(0, -rem), cats, todayD: today / DAY, elapsedToday: elapsedToday / HR,
    demRate: rate, despRate: rate * pct, despatch: Math.max(0, rem) * rate * pct, demurrage: Math.max(0, -rem) * rate, pct };
}

/** cargo loaded per the daily draft surveys */
export function cargo(id, win, asOf) {
  const nm = DB.get("nomination", id), all = DB.live("draft_survey_report").filter((r) => r.nomination_id === id).sort((a, b) => (+a.report_no || 0) - (+b.report_no || 0) || ms(a.survey_as_of) - ms(b.survey_as_of));
  const upto = all.filter((r) => isNaN(asOf) || ms(r.survey_as_of) <= asOf), toDate = upto.reduce((s, r) => s + (+r.loaded_today_wmt || 0), 0), tl = upto.reduce((s, r) => s + (+r.truckloads_today || 0), 0);
  const today = win ? upto.filter((r) => ms(r.survey_as_of) > win[0] && ms(r.survey_as_of) <= win[1]).reduce((s, r) => s + (+r.loaded_today_wmt || 0), 0) : 0;
  const plan = +nm?.stowage_plan_wmt || +nm?.bl_qty_wmt || 0;
  return { all, upto, toDate, today, previous: toDate - today, plan, balance: Math.max(0, plan - toDate), pct: plan ? toDate / plan : 0, tl };
}
