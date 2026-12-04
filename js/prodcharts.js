// Material Movement → Monthly production: charts and a monthly KPI table built from the Monthly production rows.
// Plain SVG, no library. Colours: fixed categorical order (blue, orange, aqua) from the validated reference palette.
import * as DB from "./db.js";
import { h, card } from "./ui.js";

export const C = ["#257de0", "#f47230", "#00b894"], INK = "#191919", INK2 = "#666666", GRID = "#e6e8ec";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "—");
const n2 = (x) => (isFinite(x) ? x.toFixed(2) : "—");
const num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const S = (tag, a = {}, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(a)) if (v != null) e.setAttribute(k, v); for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k))); return e; };
const nice = (m) => { if (!(m > 0)) return 1; const p = 10 ** Math.floor(Math.log10(m)), f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k" : String(+v.toFixed(2)));

/** month rows for a year: per operator and combined */
export function monthly(year) {
  const ops = new Map(); for (const c of DB.live("contractor")) ops.set(c.id, c.name);
  const rows = DB.live("mpd_production").filter((r) => String(r.period || "").startsWith(year + "-"));
  const names = [...new Set(rows.map((r) => ops.get(r.operator_id) || "Not set"))].sort();
  const months = [...new Set(rows.map((r) => String(r.period).slice(0, 7)))].sort();
  const now = new Date(), cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const M = months.map((p) => {
    const [y, m] = p.split("-").map(Number), dim = new Date(y, m, 0).getDate(), days = p === cur ? now.getDate() : dim;
    const by = {}; for (const n of names) by[n] = { ore: 0, waste: 0, lim: 0, sap: 0, trips: 0 };
    for (const r of rows.filter((x) => String(x.period).slice(0, 7) === p)) {
      const o = by[ops.get(r.operator_id) || "Not set"], ore = num(r.ore_wmt) || num(r.limonite_wmt) + num(r.saprolite_wmt) + num(r.transition_wmt) + num(r.lowgrade_wmt);
      o.ore += ore; o.waste += num(r.waste_wmt) + num(r.topsoil_wmt); o.lim += num(r.limonite_wmt); o.sap += num(r.saprolite_wmt); o.trips += num(r.ore_trips) + num(r.waste_trips);
    }
    const all = Object.values(by).reduce((a, o) => ({ ore: a.ore + o.ore, waste: a.waste + o.waste, lim: a.lim + o.lim, sap: a.sap + o.sap, trips: a.trips + o.trips }), { ore: 0, waste: 0, lim: 0, sap: 0, trips: 0 });
    return { p, label: MON[m - 1], days, by, all };
  });
  return { names, M };
}

/** a tooltip that follows the pointer inside the chart box */
function tip(box) { const t = h("div", { class: "ctip" }); box.append(t); return { show: (e, html) => { t.innerHTML = html; t.style.display = "block"; const r = box.getBoundingClientRect(); t.style.left = Math.min(e.clientX - r.left + 12, r.width - 190) + "px"; t.style.top = e.clientY - r.top + 12 + "px"; }, hide: () => (t.style.display = "none") }; }
export const legend = (items) => h("div", { class: "clegend" }, items.map(([c, l]) => h("span", {}, h("i", { style: `background:${c}` }), l)));

/** grouped bars: groups = months, series = [{ name, color, get(month) }] */
export function bars(M, series, unit, fmt = n0, ref = null) {
  const W = 640, H = 240, L = 48, B = 26, T = 10, R = 8, pw = W - L - R, ph = H - T - B;
  const max = nice(Math.max(1, ...M.flatMap((m) => series.map((s) => s.get(m))).filter(isFinite)) / 4) * 4, y = (v) => T + ph - (v / max) * ph;
  const gw = pw / Math.max(1, M.length), bw = Math.min(28, (gw - 10) / series.length - 2);
  const box = h("div", { class: "cbox" }), tt = tip(box), svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart" });
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; svg.append(S("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: GRID }), S("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", fill: INK2, "font-size": 11 }, short(v))); }
  M.forEach((m, i) => {
    const x0 = L + gw * i + (gw - (bw + 2) * series.length + 2) / 2;
    series.forEach((s, j) => { const v = s.get(m), x = x0 + j * (bw + 2), top = y(v), hh = Math.max(0, T + ph - top);
      if (hh > 0) svg.append(S("path", { d: `M${x},${T + ph}V${top + Math.min(4, hh)}q0,-4 4,-4h${bw - 8}q4,0 4,4V${T + ph}Z`, fill: s.color })); });
    svg.append(S("text", { x: L + gw * i + gw / 2, y: H - 8, "text-anchor": "middle", fill: INK2, "font-size": 11 }, m.label));
    const hit = S("rect", { x: L + gw * i, y: T, width: gw, height: ph, fill: "transparent" });
    hit.addEventListener("mousemove", (e) => tt.show(e, `<b>${m.label}</b>` + series.map((s) => `<div><i style="background:${s.color}"></i>${s.name}: ${fmt(s.get(m))} ${unit}</div>`).join("")));
    hit.addEventListener("mouseleave", tt.hide); svg.append(hit);
  });
  if (ref && isFinite(ref.value)) svg.append(S("line", { x1: L, x2: W - R, y1: y(ref.value), y2: y(ref.value), stroke: INK, "stroke-dasharray": "4 3" }), S("text", { x: W - R, y: y(ref.value) - 4, "text-anchor": "end", fill: INK, "font-size": 11, stroke: "#fff", "stroke-width": 3, "paint-order": "stroke" }, `${ref.label} ${fmt(ref.value)}`));
  svg.append(S("line", { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: INK2 }));
  box.append(svg); return box;
}

/** lines: series = [{ name, color, get(month) -> number or NaN }] */
export function lines(M, series, unit, fmt = n0) {
  const W = 640, H = 240, L = 48, B = 26, T = 10, R = 70, pw = W - L - R, ph = H - T - B;
  const vals = M.flatMap((m) => series.map((s) => s.get(m))).filter(isFinite), max = nice(Math.max(0.01, ...vals) / 4) * 4, y = (v) => T + ph - (v / max) * ph;
  const x = (i) => L + (M.length < 2 ? pw / 2 : (pw * i) / (M.length - 1));
  const box = h("div", { class: "cbox" }), tt = tip(box), svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart" });
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; svg.append(S("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: GRID }), S("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", fill: INK2, "font-size": 11 }, short(v))); }
  M.forEach((m, i) => svg.append(S("text", { x: x(i), y: H - 8, "text-anchor": "middle", fill: INK2, "font-size": 11 }, m.label)));
  const cross = S("line", { y1: T, y2: T + ph, stroke: INK2, "stroke-dasharray": "3 3", visibility: "hidden" }); svg.append(cross);
  const ends = [];
  for (const s of series) {
    let d = "", pen = false, lastI = -1;
    M.forEach((m, i) => { const v = s.get(m); if (!isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i)},${y(v)}`; pen = true; lastI = i; });
    svg.append(S("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round" }));
    M.forEach((m, i) => { const v = s.get(m); if (isFinite(v)) svg.append(S("circle", { cx: x(i), cy: y(v), r: 4, fill: s.color, stroke: "#fff", "stroke-width": 2 })); });
    if (lastI >= 0) ends.push({ x: x(lastI) + 8, y: y(s.get(M[lastI])) + 4, name: s.name });
  }
  ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;   // keep end labels apart
  for (const e of ends) svg.append(S("text", { x: e.x, y: e.y, fill: INK, "font-size": 11 }, e.name));
  const hit = S("rect", { x: L, y: T, width: pw, height: ph, fill: "transparent" });
  hit.addEventListener("mousemove", (e) => { const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W, i = Math.max(0, Math.min(M.length - 1, Math.round(M.length < 2 ? 0 : ((px - L) / pw) * (M.length - 1)))), m = M[i];
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    tt.show(e, `<b>${m.label}</b>` + series.map((s) => `<div><i style="background:${s.color}"></i>${s.name}: ${fmt(s.get(m))}${unit ? " " + unit : ""}</div>`).join("")); });
  hit.addEventListener("mouseleave", () => { tt.hide(); cross.setAttribute("visibility", "hidden"); }); svg.append(hit);
  svg.append(S("line", { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: INK2 }));
  box.append(svg); return box;
}

/** KPI cards: [{ label, value, unit, sub }] */
export const kpiCards = (items) => h("div", { class: "kcards" }, items.filter(Boolean).map((k) => h("div", { class: "kcard" + (k.tone ? " " + k.tone : "") }, h("div", { class: "klab" }, k.label),
  h("div", { class: "kval" }, k.value, k.unit ? h("span", { class: "kunit" }, " " + k.unit) : ""), k.sub ? h("div", { class: "ksub" }, k.sub) : "")));
/** a dashboard section: title row with optional tools on the right */
export const section = (title, sub, tools, ...kids) => h("div", { class: "dsec" }, h("div", { class: "dhead" }, h("div", {}, h("div", { class: "dtitle" }, title), sub ? h("div", { class: "dsub" }, sub) : ""), tools || ""), ...kids);
export const panel = (title, sub, chart, leg) => h("div", { class: "cpanel" }, h("div", { class: "ctitle" }, title), sub ? h("div", { class: "csub" }, sub) : "", leg || "", chart);

/** the charts and KPI table for Monthly production */
export function productionCharts(root) {
  const years = [...new Set(DB.live("mpd_production").map((r) => String(r.period || "").slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort();
  const pick = h("select", { onchange: () => draw() }, years.map((y) => h("option", { value: y, selected: y === years.at(-1) }, y)));
  const body = h("div", {});
  const draw = () => {
    if (!years.length) return body.replaceChildren(h("p", { class: "muted" }, "No monthly production yet."));
    const { names, M } = monthly(pick.value), ops = names.slice(0, 3);
    const pc = (a, b) => (b > 0 ? Math.round((a / b) * 100) + "%" : "—"), best = M.reduce((a, m) => (m.all.ore / m.days > a.all.ore / a.days ? m : a), M[0]);
    const sr = (o) => (o.ore > 0 ? o.waste / o.ore : NaN), tot = M.reduce((a, m) => ({ ore: a.ore + m.all.ore, waste: a.waste + m.all.waste, days: a.days + m.days, trips: a.trips + m.all.trips }), { ore: 0, waste: 0, days: 0, trips: 0 });
    const opSeries = ops.map((n, i) => ({ name: n, color: C[i], get: (m) => m.by[n].ore + m.by[n].waste }));
    body.replaceChildren(
      kpiCards([
        { label: "Ore mined", value: n0(tot.ore), unit: "WMT", sub: `avg ${n0(tot.ore / M.length)} per month` },
        { label: "Limonite", value: n0(M.reduce((a, m) => a + m.all.lim, 0)), unit: "WMT", sub: `${pc(M.reduce((a, m) => a + m.all.lim, 0), tot.ore)} of ore` },
        { label: "Saprolite", value: n0(M.reduce((a, m) => a + m.all.sap, 0)), unit: "WMT", sub: `${pc(M.reduce((a, m) => a + m.all.sap, 0), tot.ore)} of ore` },
        { label: "Waste", value: n0(tot.waste), unit: "WMT", sub: `avg ${n0(tot.waste / M.length)} per month` },
        { label: "Material moved", value: n0(tot.ore + tot.waste), unit: "WMT", sub: ops.map((n) => `${n} ${pc(M.reduce((a, m) => a + m.by[n].ore + m.by[n].waste, 0), tot.ore + tot.waste)}`).join(" · ") },
        { label: "Stripping ratio", value: n2(tot.waste / tot.ore), unit: ": 1", sub: "waste ÷ ore, year to date" },
        { label: "Ore per day", value: n0(tot.ore / tot.days), unit: "WMT", sub: `peak ${best.label} ${n0(best.all.ore / best.days)}` },
        { label: "Trips", value: n0(tot.trips), sub: `avg ${n0(tot.trips / tot.days)} per day` }]),
      h("div", { class: "cgrid" },
        panel("Material movement per contractor", "Ore + waste moved, WMT per month", bars(M, opSeries, "WMT"), legend(opSeries.map((s) => [s.color, s.name]))),
        panel("Monthly production trend", "Ore mined, WMT per month (all contractors)", lines(M, [{ name: "Limonite", color: C[0], get: (m) => m.all.lim }, { name: "Saprolite", color: C[1], get: (m) => m.all.sap }, { name: "Total ore", color: C[2], get: (m) => m.all.ore }], "WMT"),
          legend([[C[0], "Limonite"], [C[1], "Saprolite"], [C[2], "Total ore"]])),
        panel("Waste stripping ratio", "Waste ÷ ore (WMT : WMT); blank where no ore was mined", lines(M, [...ops.slice(0, 2).map((n, i) => ({ name: n, color: C[i], get: (m) => sr(m.by[n]) })), { name: "All", color: C[2], get: (m) => sr(m.all) }], "", n2),
          legend([...ops.slice(0, 2).map((n, i) => [C[i], n]), [C[2], "All contractors"]])),
        panel("Daily averages per month", "WMT per calendar day (month to date for the current month)", bars(M, [{ name: "Ore", color: C[0], get: (m) => m.all.ore / m.days }, { name: "Waste", color: C[1], get: (m) => m.all.waste / m.days }], "WMT/day"),
          legend([[C[0], "Ore per day"], [C[1], "Waste per day"]]))),
      section("Monthly summary", "WMT per month; daily figures per calendar day", null, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Month", "Days", ...ops.flatMap((n) => [`${n} ore`, `${n} waste`]), "Limonite", "Saprolite", "Total ore", "Total waste", "Material moved", "Stripping ratio", "Ore / day", "Waste / day", "Trips / day"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, M.map((m) => h("tr", {}, [m.label, m.days, ...ops.flatMap((n) => [n0(m.by[n].ore), n0(m.by[n].waste)]), n0(m.all.lim), n0(m.all.sap), n0(m.all.ore), n0(m.all.waste), n0(m.all.ore + m.all.waste), n2(sr(m.all)), n0(m.all.ore / m.days), n0(m.all.waste / m.days), n0(m.all.trips / m.days)].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))),
        h("tfoot", {}, h("tr", {}, ["Year to date", tot.days, ...ops.flatMap((n) => [n0(M.reduce((s, m) => s + m.by[n].ore, 0)), n0(M.reduce((s, m) => s + m.by[n].waste, 0))]), n0(M.reduce((s, m) => s + m.all.lim, 0)), n0(M.reduce((s, m) => s + m.all.sap, 0)), n0(tot.ore), n0(tot.waste), n0(tot.ore + tot.waste), n2(tot.waste / tot.ore), n0(tot.ore / tot.days), n0(tot.waste / tot.days), n0(tot.trips / tot.days)].map((x, i) => h("th", { class: i ? "r" : "" }, String(x))))))),
      h("p", { class: "muted small" }, "Days = calendar days of the month (to today for the current month), counted only for months with production rows. Waste includes topsoil. Stripping ratio = waste WMT ÷ ore WMT.")));
  };
  root.append(h("div", { class: "dash" }, section("Production dashboard", "Monthly production by contractor", h("label", { class: "row" }, "Year ", pick), body))); draw();
  DB.subscribe((t) => { if (root.isConnected && t === "mpd_production") draw(); });
}
