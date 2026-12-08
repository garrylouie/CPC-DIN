// Material Movement → Monthly production: charts and a monthly KPI table built from the Monthly production rows.
// Plain SVG, no library. Colours: fixed categorical order (blue, orange, aqua) from the validated reference palette.
import { prodRows } from "./tf.js";
import * as DB from "./db.js";
import { h, card } from "./ui.js";

export const C = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];   // theme colours (light / dark) from css/app.css
const INK = "var(--c-ink)", INK2 = "var(--c-ink2)", GRID = "var(--c-grid)";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "—");
const n2 = (x) => (isFinite(x) ? x.toFixed(2) : "—");
const num = (x) => (x === null || x === undefined || x === "" ? 0 : +x || 0);
const S = (tag, a = {}, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); let st = "";
  for (const [k, v] of Object.entries(a)) { if (v == null) continue; if ((k === "fill" || k === "stroke") && String(v).startsWith("var(")) st += `${k}:${v};`; else e.setAttribute(k, v); }
  if (st) e.setAttribute("style", st + (a.style || "")); for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k))); return e; };
const nice = (m) => { if (!(m > 0)) return 1; const p = 10 ** Math.floor(Math.log10(m)), f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : v >= 1e3 ? (v / 1e3).toFixed(v >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k" : String(+v.toFixed(2)));

/** month rows for a year: per operator and combined */
export function monthly(year) {
  const ops = new Map(); for (const c of DB.live("contractor")) ops.set(c.id, c.name);
  const rows = prodRows().filter((r) => String(r.period || "").startsWith(year + "-"));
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
export function bars(M, series, unit, fmt = n0, ref = null, opts = {}) {
  const any = opts.isPicked && M.some((m, i) => opts.isPicked(m, i));
  const W = 640, H = 240, L = 48, B = 26, T = 10, R = 8, pw = W - L - R, ph = H - T - B;
  // series with a `stack` key are stacked: one column per stack per month (e.g. In and Out), segments in series order from the base up
  const stacked = series.some((s) => s.stack), keys = stacked ? [...new Set(series.map((s) => s.stack || s.name))] : series.map((s, j) => j), inK = (s, j) => (stacked ? s.stack || s.name : j);
  const val = (s, m) => { const v = s.get(m); return isFinite(v) && v > 0 ? v : 0; }, colSum = (m, k) => series.reduce((a, s, j) => a + (inK(s, j) === k ? val(s, m) : 0), 0);
  const max = nice(Math.max(1, ...M.flatMap((m) => (stacked ? keys.map((k) => colSum(m, k)) : series.map((s) => s.get(m)))).filter(isFinite)) / 4) * 4, y = (v) => T + ph - (v / max) * ph;
  const gw = pw / Math.max(1, M.length), bw = Math.min(stacked ? 34 : 28, (gw - 10) / keys.length - 2);
  const box = h("div", { class: "cbox" }), tt = tip(box), svg = S("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart" });
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; svg.append(S("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: GRID }), S("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", fill: INK2, "font-size": 11 }, short(v))); }
  M.forEach((m, i) => {
    const x0 = L + gw * i + (gw - (bw + 2) * keys.length + 2) / 2, dim = any && !opts.isPicked(m, i);
    if (stacked) keys.forEach((k, c) => { const x = x0 + c * (bw + 2), parts = series.filter((s, j) => inK(s, j) === k && val(s, m) > 0); let base = 0;
      parts.forEach((s, n) => { const v = val(s, m), yb = y(base), yt = y(base + v), last = n === parts.length - 1, r = last ? Math.min(4, yb - yt) : 0;
        svg.append(S("path", { d: last ? `M${x},${yb}V${yt + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${yb}Z` : `M${x},${yb}V${yt}h${bw}V${yb}Z`, fill: s.color, stroke: "var(--bg2)", "stroke-width": n ? 1 : 0, class: "bar" + (dim ? " dim" : "") })); base += v; });
      if (opts.colLabels && keys.length > 1 && bw >= 14) svg.append(S("text", { x: x + bw / 2, y: Math.max(T + 9, y(base) - 4), "text-anchor": "middle", fill: INK2, "font-size": 9.5 }, String(k).slice(0, 3))); });
    else series.forEach((s, j) => { const v = s.get(m), x = x0 + j * (bw + 2), top = y(v), hh = Math.max(0, T + ph - top);
      if (hh > 0) svg.append(S("path", { d: `M${x},${T + ph}V${top + Math.min(4, hh)}q0,-4 4,-4h${bw - 8}q4,0 4,4V${T + ph}Z`, fill: s.color, class: "bar" + (any && !opts.isPicked(m, i) ? " dim" : "") })); });
    svg.append(S("text", { x: L + gw * i + gw / 2, y: H - 8, "text-anchor": "middle", fill: INK2, "font-size": 11 }, m.label));
    const hit = S("rect", { x: L + gw * i, y: T, width: gw, height: ph, fill: "transparent", class: opts.onPick ? "hit" : null });
    hit.addEventListener("mousemove", (e) => tt.show(e, `<b>${m.label}</b>` + (stacked ? keys.map((k) => `<div><b>${k}: ${fmt(colSum(m, k))} ${unit}</b></div>` + series.filter((s, j) => inK(s, j) === k).map((s) => `<div style="padding-left:8px"><i style="background:${s.color}"></i>${s.name}: ${fmt(val(s, m))} ${unit}</div>`).join("")).join("") : series.map((s) => `<div><i style="background:${s.color}"></i>${s.name}: ${fmt(s.get(m))} ${unit}</div>`).join("")) + (opts.onPick ? `<div class="small" style="opacity:.7">Click to ${opts.isPicked?.(m, i) ? "clear" : "filter"}</div>` : "")));
    if (opts.onPick) hit.addEventListener("click", () => { tt.hide(); opts.onPick(m, i); });
    hit.addEventListener("mouseleave", tt.hide); svg.append(hit);
  });
  if (ref && isFinite(ref.value)) svg.append(S("line", { x1: L, x2: W - R, y1: y(ref.value), y2: y(ref.value), stroke: INK, "stroke-dasharray": "4 3" }), S("text", { x: W - R, y: y(ref.value) - 4, "text-anchor": "end", fill: INK, "font-size": 11, stroke: "var(--bg2)", "stroke-width": 3, "paint-order": "stroke" }, `${ref.label} ${fmt(ref.value)}`));
  svg.append(S("line", { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: INK2 }));
  box.append(svg); return box;
}

/** lines: series = [{ name, color, get(month) -> number or NaN }] */
export function lines(M, series, unit, fmt = n0, opts = {}) {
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
    M.forEach((m, i) => { const v = s.get(m); if (isFinite(v)) svg.append(S("circle", { cx: x(i), cy: y(v), r: 4, fill: s.color, stroke: "var(--bg2)", "stroke-width": 2, class: opts.isPicked && !opts.isPicked(m, i) ? "dim" : null })); });
    if (lastI >= 0) ends.push({ x: x(lastI) + 8, y: y(s.get(M[lastI])) + 4, name: s.name });
  }
  ends.sort((a, b) => a.y - b.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;   // keep end labels apart
  for (const e of ends) svg.append(S("text", { x: e.x, y: e.y, fill: INK, "font-size": 11 }, e.name));
  const hit = S("rect", { x: L, y: T, width: pw, height: ph, fill: "transparent", class: opts.onPick ? "hit" : null });
  const idx = (e) => { const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; return Math.max(0, Math.min(M.length - 1, Math.round(M.length < 2 ? 0 : ((px - L) / pw) * (M.length - 1)))); };
  if (opts.onPick) hit.addEventListener("click", (e) => { const i = idx(e); tt.hide(); opts.onPick(M[i], i); });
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
  const y0 = years.includes(yearNow()) ? yearNow() : years.at(-1);
  const pick = h("select", { onchange: () => { pickM = ""; draw(); } }, years.map((y) => h("option", { value: y, selected: y === y0 }, y)));
  let pickM = "", view = localStorage.getItem("cpcdin_mm_view") || "all";   // month picked on a chart; contractor chart measure
  onYear(root, (y) => { if (years.includes(y)) { pick.value = y; pickM = ""; draw(); } });
  const body = h("div", {});
  const draw = () => {
    if (!years.length) return body.replaceChildren(h("p", { class: "muted" }, "No monthly production yet."));
    const { names, M: MA } = monthly(pick.value), ops = names.slice(0, 3), M = pickM ? MA.filter((m) => m.p === pickM) : MA;
    const mOpt = { onPick: (m) => { pickM = pickM === m.p ? "" : m.p; draw(); }, isPicked: (m) => !pickM || pickM === m.p };
    const pc = (a, b) => (b > 0 ? Math.round((a / b) * 100) + "%" : "—"), best = M.reduce((a, m) => (m.all.ore / m.days > a.all.ore / a.days ? m : a), M[0]);
    const sr = (o) => (o.ore > 0 ? o.waste / o.ore : NaN), tot = M.reduce((a, m) => ({ ore: a.ore + m.all.ore, waste: a.waste + m.all.waste, days: a.days + m.days, trips: a.trips + m.all.trips }), { ore: 0, waste: 0, days: 0, trips: 0 });
    const VG = { all: (o) => o.ore + o.waste, ore: (o) => o.ore, waste: (o) => o.waste };
    const opSeries = ops.map((n, i) => ({ name: n, color: C[i], get: (m) => VG[view](m.by[n]) }));
    body.replaceChildren(
      pickbar([pickM && [M[0]?.label + " " + pickM.slice(0, 4), () => { pickM = ""; draw(); }]]),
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
        panelT("Material movement per contractor", "WMT per month; click a month to filter the page", seg([["all", "Ore + waste"], ["ore", "Ore"], ["waste", "Waste"]], view, (v) => { view = v; localStorage.setItem("cpcdin_mm_view", v); draw(); }),
          bars(MA, opSeries, "WMT", n0, null, mOpt), legend(opSeries.map((s) => [s.color, s.name]))),
        panel("Monthly production trend", "Ore mined, WMT per month (all contractors)", lines(MA, [{ name: "Limonite", color: C[0], get: (m) => m.all.lim }, { name: "Saprolite", color: C[1], get: (m) => m.all.sap }, { name: "Total ore", color: C[2], get: (m) => m.all.ore }], "WMT", n0, mOpt),
          legend([[C[0], "Limonite"], [C[1], "Saprolite"], [C[2], "Total ore"]])),
        panel("Waste stripping ratio", "Waste ÷ ore (WMT : WMT); blank where no ore was mined", lines(MA, [...ops.slice(0, 2).map((n, i) => ({ name: n, color: C[i], get: (m) => sr(m.by[n]) })), { name: "All", color: C[2], get: (m) => sr(m.all) }], "", n2, mOpt),
          legend([...ops.slice(0, 2).map((n, i) => [C[i], n]), [C[2], "All contractors"]])),
        panel("Daily averages per month", "WMT per calendar day (month to date for the current month)", bars(MA, [{ name: "Ore", color: C[0], get: (m) => m.all.ore / m.days }, { name: "Waste", color: C[1], get: (m) => m.all.waste / m.days }], "WMT/day", n0, null, mOpt),
          legend([[C[0], "Ore per day"], [C[1], "Waste per day"]]))),
      section("Monthly summary", "WMT per month; daily figures per calendar day", null, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Month", "Days", ...ops.flatMap((n) => [`${n} ore`, `${n} waste`]), "Limonite", "Saprolite", "Total ore", "Total waste", "Material moved", "Stripping ratio", "Ore / day", "Waste / day", "Trips / day"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, MA.map((m) => h("tr", { class: pickM === m.p ? "pick" : "", onclick: () => mOpt.onPick(m) }, [m.label, m.days, ...ops.flatMap((n) => [n0(m.by[n].ore), n0(m.by[n].waste)]), n0(m.all.lim), n0(m.all.sap), n0(m.all.ore), n0(m.all.waste), n0(m.all.ore + m.all.waste), n2(sr(m.all)), n0(m.all.ore / m.days), n0(m.all.waste / m.days), n0(m.all.trips / m.days)].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))),
        h("tfoot", {}, h("tr", {}, ["Year to date", tot.days, ...ops.flatMap((n) => [n0(M.reduce((s, m) => s + m.by[n].ore, 0)), n0(M.reduce((s, m) => s + m.by[n].waste, 0))]), n0(M.reduce((s, m) => s + m.all.lim, 0)), n0(M.reduce((s, m) => s + m.all.sap, 0)), n0(tot.ore), n0(tot.waste), n0(tot.ore + tot.waste), n2(tot.waste / tot.ore), n0(tot.ore / tot.days), n0(tot.waste / tot.days), n0(tot.trips / tot.days)].map((x, i) => h("th", { class: i ? "r" : "" }, String(x))))))),
      h("p", { class: "muted small" }, "Days = calendar days of the month (to today for the current month), counted only for months with production rows. Waste includes topsoil. Stripping ratio = waste WMT ÷ ore WMT.")));
  };
  root.append(h("div", { class: "dash" }, section("Production dashboard", "Monthly production by contractor", h("label", { class: "row" }, "Year ", pick), body))); draw();
  DB.subscribe((t) => { if (root.isConnected && t === "mpd_production") draw(); });
}

/** segmented toggle: [[value, label]], current value, onChange(value) */
export const seg = (opts, value, onChange) => h("div", { class: "seg" }, opts.map(([v, l]) => h("button", { class: v === value ? "on" : "", onclick: () => onChange(v) }, l)));
/** a panel with a toggle (or any tools) at the top right */
export const panelT = (title, sub, tools, chart, leg) => h("div", { class: "cpanel" }, h("div", { class: "chead" }, h("div", {}, h("div", { class: "ctitle" }, title), sub ? h("div", { class: "csub" }, sub) : ""), tools || ""), leg || "", chart);

/** donut chart with a clickable legend: items [{ key, label, value, color }], centre text */
export function donut(items, centre, centreSub, fmt = n0, opts = {}) {
  const total = items.reduce((a, x) => a + (x.value > 0 ? x.value : 0), 0), R = 80, r = 52, cx = 100, cy = 100, any = opts.isPicked && items.some((x) => opts.isPicked(x));
  const box = h("div", { class: "cbox donut-wrap" }), svg = S("svg", { viewBox: "0 0 200 200", class: "chart" }), tt = tip(box);
  let a0 = -Math.PI / 2;
  for (const x of items) { if (!(x.value > 0) || !total) continue;
    const a1 = a0 + (x.value / total) * Math.PI * 2 - 0.012, large = a1 - a0 > Math.PI ? 1 : 0, p = (rad, a) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
    const d = items.length === 1 || x.value === total ? `M${cx - R},${cy}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0M${cx - r},${cy}a${r},${r} 0 1,1 ${2 * r},0a${r},${r} 0 1,1 ${-2 * r},0Z`
      : `M${p(R, a0)}A${R},${R} 0 ${large},1 ${p(R, a1)}L${p(r, a1)}A${r},${r} 0 ${large},0 ${p(r, a0)}Z`;
    const sl = S("path", { d, fill: x.color, class: "slice" + (any && !opts.isPicked(x) ? " dim" : "") + (opts.onPick ? " hit" : ""), "fill-rule": "evenodd" });
    sl.addEventListener("mousemove", (e) => tt.show(e, `<b>${x.label}</b><div>${fmt(x.value)} · ${Math.round((x.value / total) * 100)}%</div>`)); sl.addEventListener("mouseleave", tt.hide);
    if (opts.onPick) sl.addEventListener("click", () => { tt.hide(); opts.onPick(x); });
    svg.append(sl); a0 = a1 + 0.012; }
  svg.append(S("text", { x: cx, y: cy - 2, "text-anchor": "middle", fill: INK, "font-size": 20, "font-weight": 700 }, centre), S("text", { x: cx, y: cy + 16, "text-anchor": "middle", fill: INK2, "font-size": 10 }, centreSub || ""));
  const leg = h("div", { class: "donut-legend" }, items.map((x) => { const row = h("div", { class: opts.isPicked?.(x) ? "on" : "", onclick: () => opts.onPick?.(x) }, h("i", { style: `background:${x.color}` }), x.label, h("span", { class: "r" }, total ? Math.round((x.value / total) * 100) + "%" : "–"), h("span", { class: "r" }, fmt(x.value))); return row; }));
  box.append(svg, leg); return box;
}

/** the year picked in the top bar (kept on this device) */
export const yearNow = () => String(localStorage.getItem("cpcdin_year") || new Date().getFullYear() - (new Date().getMonth() < 2 ? 1 : 0));
/** run fn(year) when the top-bar year changes, while root is on screen */
export function onYear(root, fn) { const f = (e) => { if (!root.isConnected) return removeEventListener("cpc:year", f); fn(e.detail); }; addEventListener("cpc:year", f); }
const MONS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** first and last day of a YYYY-MM month */
export const monthRange = (k) => { const [y, m] = k.split("-").map(Number); return [`${k}-01`, `${k}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`]; };
export const monthLabel = (k) => `${MONS[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`;
/** a row of active filters with a clear button each: [[label, clear()]] */
export const pickbar = (items) => { const xs = items.filter(Boolean); return xs.length ? h("div", { class: "pickbar" }, "Filtered: ", ...xs.map(([l, f]) => h("span", { class: "chip", title: "Clear", onclick: f }, l + " ✕"))) : ""; };
