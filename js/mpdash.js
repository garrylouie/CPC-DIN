// Manpower dashboard: safety statistics (Safety Monthly Report) and daily shift schemes, per month of the selected year, with a summary table.
import * as DB from "./db.js";
import { h } from "./ui.js";
import { n0, n2, MONTHS, today } from "./util.js";
import { bars, legend, C, kpiCards, section, panel, yearNow, onYear } from "./prodcharts.js";

export function manpowerDash(root) {
  const box = h("div", {}), num = (x) => +x || 0;
  const draw = () => {
    const Y = yearNow(), M = MONTHS.map((label, i) => ({ label, p: `${Y}-${String(i + 1).padStart(2, "0")}`, mh: 0, lti: 0, mtc: 0, fac: 0, nm: 0, pd: 0, s8: 0, sl: 0, s12: 0, wx: 0, days: 0, safety: false })), by = Object.fromEntries(M.map((m) => [m.p, m]));
    let lastLti = "";
    for (const r of DB.live("safety_monthly")) { if (r.last_lti_date && r.last_lti_date > lastLti) lastLti = r.last_lti_date; const m = by[String(r.period || "").slice(0, 7)]; if (!m) continue;
      m.safety = true; m.mh += num(r.manhours); m.lti += num(r.lti); m.mtc += num(r.mtc); m.fac += num(r.fac); m.nm += num(r.near_miss); m.pd += num(r.property_damage); }
    for (const r of DB.live("shift_day")) { const m = by[String(r.shift_date || "").slice(0, 7)]; if (!m) continue; m.days++;
      if (r.scheme === "2 x 8-hr") m.s8++; else if (r.scheme === "1 long shift") m.sl++; else if (r.scheme === "2 x 12-hr") m.s12++; if (["Weather", "Road condition"].includes(r.reason)) m.wx++; }
    const X = M.filter((m) => m.safety || m.days), S = (k) => M.reduce((a, m) => a + m[k], 0), mh = S("mh"), lti = S("lti"), days = S("days"), ltifr = (l, hrs) => (hrs > 0 ? (l * 1e6) / hrs : NaN);
    const dwl = lastLti ? Math.floor((Date.parse(today()) - Date.parse(lastLti)) / 864e5) : NaN, pct = (k) => (days ? `${Math.round((S(k) / days) * 100)}%` : "–");
    if (!X.length) return box.replaceChildren(h("p", { class: "muted" }, `No Safety Monthly Report or daily shift scheme recorded for ${Y}.`));
    box.replaceChildren(h("div", { class: "dash" },
      section("Safety", `${Y} · from the Safety Monthly Report`, null,
        kpiCards([{ label: "Man-hours", value: n0(mh), sub: `${M.filter((m) => m.safety).length} month(s) reported` },
          { label: "Lost Time Injuries", value: String(lti), sub: `LTIFR ${isFinite(ltifr(lti, mh)) ? n2(ltifr(lti, mh)) : "–"} per 1,000,000 man-hours`, tone: lti ? "bad" : "good" },
          { label: "Medical Treatment / First Aid", value: `${S("mtc")} / ${S("fac")}`, sub: "cases in the year" },
          { label: "Near Miss / Property Damage", value: `${S("nm")} / ${S("pd")}`, sub: "reports in the year" },
          { label: "Days Without LTI", value: isFinite(dwl) ? n0(dwl) : "–", sub: lastLti ? `last LTI ${lastLti}` : "no LTI date recorded" }]),
        h("div", { class: "cgrid" },
          panel("Man-hours by Month", "Hours worked, all departments", bars(X, [{ name: "Man-hours", color: C[0], get: (m) => m.mh }], "h", n0)),
          panel("Incidents by Month", "Number of cases", bars(X, [{ name: "Lost time injury", color: C[3], get: (m) => m.lti }, { name: "Medical treatment", color: C[1], get: (m) => m.mtc }, { name: "First aid", color: C[2], get: (m) => m.fac }, { name: "Near miss", color: C[0], get: (m) => m.nm }, { name: "Property damage", color: C[4], get: (m) => m.pd }], "cases", n0),
            legend([[C[3], "Lost time injury"], [C[1], "Medical treatment"], [C[2], "First aid"], [C[0], "Near miss"], [C[4], "Property damage"]])))),
      section("Shift Schemes", `${n0(days)} day(s) recorded in ${Y}`, null,
        kpiCards([{ label: "2 x 8-hr", value: n0(S("s8")), unit: "days", sub: pct("s8") + " of recorded days" }, { label: "1 Long Shift", value: n0(S("sl")), unit: "days", sub: pct("sl") + " of recorded days" },
          { label: "2 x 12-hr", value: n0(S("s12")), unit: "days", sub: pct("s12") + " of recorded days" }, { label: "Weather or Road Days", value: n0(S("wx")), unit: "days", sub: "scheme set for weather or road condition", tone: S("wx") ? "warn" : "" }]),
        h("div", { class: "cgrid" }, panel("Shift Scheme by Month", "Days on each scheme", bars(X, [{ name: "2 x 8-hr", color: C[0], get: (m) => m.s8 }, { name: "1 long shift", color: C[1], get: (m) => m.sl }, { name: "2 x 12-hr", color: C[2], get: (m) => m.s12 }], "days", n0),
          legend([[C[0], "2 x 8-hr"], [C[1], "1 long shift"], [C[2], "2 x 12-hr"]])))),
      section("Summary by Month", null, null, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Month", "Man-hours", "LTI", "Medical treatment", "First aid", "Near miss", "Property damage", "LTIFR", "2 x 8-hr days", "Long shift days", "2 x 12-hr days", "Weather or road days"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, X.map((m) => h("tr", {}, [m.label, m.safety ? n0(m.mh) : "–", m.lti, m.mtc, m.fac, m.nm, m.pd, isFinite(ltifr(m.lti, m.mh)) ? n2(ltifr(m.lti, m.mh)) : "–", m.s8, m.sl, m.s12, m.wx].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))),
        h("tfoot", {}, h("tr", {}, ["Total", n0(mh), lti, S("mtc"), S("fac"), S("nm"), S("pd"), isFinite(ltifr(lti, mh)) ? n2(ltifr(lti, mh)) : "–", S("s8"), S("sl"), S("s12"), S("wx")].map((x, i) => h("th", { class: i ? "r" : "" }, String(x)))))))),
      h("p", { class: "muted small" }, "LTIFR = lost time injuries × 1,000,000 ÷ man-hours. Headcount and attendance will join this dashboard when their entry screens are built.")));
  };
  root.append(box); draw(); onYear(root, draw);
  DB.subscribe((t) => { if (root.isConnected && ["safety_monthly", "shift_day"].includes(t)) draw(); });
}
