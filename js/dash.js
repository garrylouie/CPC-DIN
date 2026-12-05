// Compact dashboards: one filter bar (Year, Month, Contractor, Material) drives one set of cards and charts.
// Used by the Executive Dashboard and the Material Movement dashboard; the filters are shared and kept on this device.
import * as DB from "./db.js";
import { h, card } from "./ui.js";
import { monthly, kpiCards, bars, lines, panelT, legend, C, yearNow, onYear, section } from "./prodcharts.js";
import { fifo } from "./fuel.js";
import { canView } from "./access.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const n0 = (x) => (isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–");
const n2 = (x) => (isFinite(x) ? x.toFixed(2) : "–");
const P = (k, d = "") => localStorage.getItem("cpcdin_df_" + k) ?? d, SP = (k, v) => localStorage.setItem("cpcdin_df_" + k, v);
export const MATERIALS = [["all", "All Material"], ["ore", "Ore"], ["lim", "Limonite"], ["sap", "Saprolite"], ["waste", "Waste"]];
const MATV = { all: (o) => o.ore + o.waste, ore: (o) => o.ore, lim: (o) => o.lim, sap: (o) => o.sap, waste: (o) => o.waste };
const matName = (k) => MATERIALS.find((m) => m[0] === k)?.[1] || "All Material";

/** the filter state: year (the top-bar year), month ("" = whole year), contractor ("" = all), material */
export const filters = () => ({ year: yearNow(), month: P("month"), contractor: P("contractor"), material: P("material", "all") });
const years = () => { const ys = new Set([+yearNow()]);
  for (const [t, f] of [["mpd_production", "period"], ["fuel_txn", "txn_date"], ["nomination", "sailed_at"], ["eur", "eur_date"]]) for (const r of DB.live(t)) { const y = +String(r[f] || "").slice(0, 4); if (y > 2000) ys.add(y); }
  return [...ys].sort(); };

/** the filter bar; onChange() redraws the page */
export function filterBar(onChange, opts = {}) {
  const F = filters(), ops = [...new Set(monthly(F.year).names)].filter((n) => n !== "Not set");
  const sel = (v, items, fn, title) => h("select", { title, onchange: (e) => fn(e.target.value) }, items.map(([k, l]) => h("option", { value: k, selected: String(k) === String(v) }, l)));
  const setYear = (y) => { localStorage.setItem("cpcdin_year", y); SP("month", ""); dispatchEvent(new CustomEvent("cpc:year", { detail: String(y) })); };
  return h("div", { class: "fbar" },
    h("label", {}, h("span", {}, "Year"), sel(F.year, years().map((y) => [y, y]), setYear, "Year")),
    h("label", {}, h("span", {}, "Month"), sel(F.month, [["", "All Months"], ...MON.map((m, i) => [`${F.year}-${String(i + 1).padStart(2, "0")}`, m])], (v) => { SP("month", v); onChange(); }, "Month")),
    opts.contractor === false ? "" : h("label", {}, h("span", {}, "Contractor"), sel(F.contractor, [["", "All Contractors"], ...ops.map((n) => [n, n])], (v) => { SP("contractor", v); onChange(); }, "Contractor")),
    opts.material === false ? "" : h("label", {}, h("span", {}, "Material"), sel(F.material, MATERIALS, (v) => { SP("material", v); onChange(); }, "Material")),
    F.month || F.contractor || F.material !== "all" ? h("button", { class: "btn", onclick: () => { SP("month", ""); SP("contractor", ""); SP("material", "all"); onChange(); } }, "Clear filters") : "");
}

/** production months for the filters: [{ p, label, days, o: { ore, waste, lim, sap, trips } }] (whole year, all 12 months with rows) */
export function prodMonths(F = filters()) {
  const { names, M } = monthly(F.year), c = F.contractor && names.includes(F.contractor) ? F.contractor : "";
  return M.map((m) => ({ p: m.p, label: m.label, days: m.days, o: c ? m.by[c] : m.all }));
}
/** shipped B/L WMT per month of the year (month of sailing, else completion) */
export function shipMonths(year) {
  const by = {};
  for (const r of DB.live("nomination")) { const d = String(r.sailed_at || r.completed_at || "").slice(0, 7); if (!d.startsWith(year + "-") || !(+r.bl_qty_wmt > 0)) continue; const o = (by[d] ||= { wmt: 0, n: 0 }); o.wmt += +r.bl_qty_wmt; o.n++; }
  return by;
}
const sumO = (ms) => ms.reduce((a, m) => ({ ore: a.ore + m.o.ore, waste: a.waste + m.o.waste, lim: a.lim + m.o.lim, sap: a.sap + m.o.sap, trips: a.trips + m.o.trips, days: a.days + m.days }), { ore: 0, waste: 0, lim: 0, sap: 0, trips: 0, days: 0 });
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) + "%" : "–");
const allMonths = (y) => MON.map((l, i) => ({ p: `${y}-${String(i + 1).padStart(2, "0")}`, label: l }));
/** months to chart: Jan to the last month with any data (at least to the current month of this year) */
const span = (y, keys) => { const now = new Date(), last = Math.max(...keys.map((k) => +k.slice(5, 7)), String(now.getFullYear()) === String(y) ? now.getMonth() + 1 : 0, 1); return allMonths(y).slice(0, String(y) < String(now.getFullYear()) ? 12 : last); };

/** Executive Dashboard */
export function executive(root, go) {
  const body = h("div", {});
  const draw = () => {
    const F = filters(), Y = F.year, mv = MATV[F.material], inM = (k) => !F.month || k === F.month;
    const PM = canView("production") ? prodMonths(F) : [], SM = canView("shipping") ? shipMonths(Y) : {};
    const fuel = canView("supply") ? DB.live("fuel_txn") : [], FF = fifo(fuel), use = fuel.filter((r) => r.txn_type === "Issuance" && String(r.txn_date).startsWith(Y));
    const fm = {}; for (const r of use) { const o = (fm[r.txn_date.slice(0, 7)] ||= { l: 0, c: 0 }); o.l += +r.liters || 0; o.c += FF.cost[r.id]?.cost || 0; }
    const eur = canView("equipment") ? DB.live("eur").filter((r) => String(r.eur_date).startsWith(Y) && inM(String(r.eur_date).slice(0, 7))) : [];
    const T = sumO(PM.filter((m) => inM(m.p))), moved = mv(T), shipped = Object.entries(SM).filter(([k]) => inM(k)).reduce((a, [, o]) => ({ wmt: a.wmt + o.wmt, n: a.n + o.n }), { wmt: 0, n: 0 });
    const fl = Object.entries(fm).filter(([k]) => inM(k)).reduce((a, [, o]) => ({ l: a.l + o.l, c: a.c + o.c }), { l: 0, c: 0 });
    const period = F.month ? `${MON[+F.month.slice(5) - 1]} ${Y}` : Y, who = F.contractor || "All Contractors";
    const pick = (m) => { SP("month", F.month === m.p ? "" : m.p); draw(); }, isP = (m) => !F.month || F.month === m.p;
    const X = span(Y, [...PM.map((m) => m.p), ...Object.keys(SM), ...Object.keys(fm)]), pmBy = Object.fromEntries(PM.map((m) => [m.p, m]));
    const prodOf = (k) => { const m = pmBy[k]; return m ? (F.material === "waste" || F.material === "all" ? m.o.ore : mv(m.o)) : 0; };
    const oreLbl = F.material === "lim" ? "Limonite Mined" : F.material === "sap" ? "Saprolite Mined" : "Ore Mined";
    body.replaceChildren(
      filterBar(draw),
      kpiCards([
        canView("production") && { label: `${matName(F.material)} Moved`, value: n0(moved), unit: "WMT", sub: `${who} · ${period}` },
        canView("production") && { label: "Ore Mined", value: n0(T.ore), unit: "WMT", sub: `Limonite ${pct(T.lim, T.ore)} · Saprolite ${pct(T.sap, T.ore)}` },
        canView("production") && { label: "Stripping Ratio", value: n2(T.waste / T.ore), unit: ": 1", sub: `waste ${n0(T.waste)} WMT` },
        canView("shipping") && { label: "Ore Shipped", value: n0(shipped.wmt), unit: "WMT", sub: `${shipped.n} shipment(s) on B/L · all contractors` },
        canView("supply") && { label: "Fuel Issued", value: n0(fl.l), unit: "L", sub: `FIFO ₱${n0(fl.c)} · ${fl.l ? n2(fl.c / fl.l) : "–"} PHP/L` },
        canView("supply") && canView("production") && { label: "Fuel per WMT Moved", value: T.ore + T.waste > 0 ? n2(fl.l / (T.ore + T.waste)) : "–", unit: "L/WMT", sub: "site fuel ÷ all material moved" },
        canView("equipment") && { label: "Equipment Hours", value: n0(eur.reduce((a, r) => a + (+r.actual_hours || 0), 0)), unit: "h", sub: `${new Set(eur.map((r) => r.unit_id)).size} unit(s) with EUR` }]),
      h("div", { class: "cgrid" },
        canView("production") || canView("shipping") ? panelT(`Mine Production vs Shipment, ${Y}`, `${oreLbl} (${who}) and ore shipped on B/L, WMT per month · click a month to filter`, "",
          bars(X, [{ name: oreLbl, color: C[0], get: (m) => prodOf(m.p) }, { name: "Shipped (B/L)", color: C[2], get: (m) => SM[m.p]?.wmt || 0 }], "WMT", n0, null, { onPick: pick, isPicked: isP }),
          legend([[C[0], oreLbl], [C[2], "Shipped (B/L)"]])) : "",
        canView("production") ? panelT(`Material Movement, ${Y}`, `${who} · WMT per month`, "",
          bars(X, F.material === "all" ? [{ name: "Ore", color: C[0], get: (m) => pmBy[m.p]?.o.ore || 0 }, { name: "Waste", color: C[1], get: (m) => pmBy[m.p]?.o.waste || 0 }] : [{ name: matName(F.material), color: C[0], get: (m) => (pmBy[m.p] ? mv(pmBy[m.p].o) : 0) }], "WMT", n0, null, { onPick: pick, isPicked: isP }),
          legend(F.material === "all" ? [[C[0], "Ore"], [C[1], "Waste"]] : [[C[0], matName(F.material)]])) : "",
        canView("supply") ? panelT(`Fuel Issued, ${Y}`, "Litres per month, all equipment", "", bars(X, [{ name: "Litres", color: C[3], get: (m) => fm[m.p]?.l || 0 }], "L", n0, null, { onPick: pick, isPicked: isP })) : ""));
    const setup = ["equipment_unit", "mining_area", "stock_pile"].filter((x) => !DB.live(x).length);
    if (setup.length) body.append(card("Set Up First", h("p", {}, "Trip tickets need these registers. Import or add them under Master Data.")));
  };
  root.append(h("div", { class: "dash" }, body)); draw(); onYear(root, draw);
  DB.subscribe((t) => { if (root.isConnected && ["mpd_production", "nomination", "fuel_txn", "eur"].includes(t)) draw(); });
}

/** Material Movement dashboard */
export function productionDash(root) {
  const body = h("div", {});
  const draw = () => {
    const F = filters(), Y = F.year, PM = prodMonths(F), inM = (k) => !F.month || k === F.month, mv = MATV[F.material];
    if (!PM.length) return body.replaceChildren(filterBar(draw), h("p", { class: "muted" }, `No monthly production for ${Y} yet. Add it under Monthly Production.`));
    const sel = PM.filter((m) => inM(m.p)), T = sumO(sel), who = F.contractor || "All Contractors", period = F.month ? `${MON[+F.month.slice(5) - 1]} ${Y}` : `${Y}, year to date`;
    const best = sel.reduce((a, m) => (m.o.ore / m.days > a.o.ore / a.days ? m : a), sel[0]);
    const pick = (m) => { SP("month", F.month === m.p ? "" : m.p); draw(); }, opt = { onPick: pick, isPicked: (m) => !F.month || F.month === m.p };
    const sr = (o) => (o.ore > 0 ? o.waste / o.ore : NaN);
    body.replaceChildren(filterBar(draw),
      kpiCards([
        { label: `${matName(F.material)} Moved`, value: n0(mv(T)), unit: "WMT", sub: `${who} · ${period}` },
        { label: "Ore Mined", value: n0(T.ore), unit: "WMT", sub: `avg ${n0(T.ore / sel.length)} per month` },
        { label: "Limonite", value: n0(T.lim), unit: "WMT", sub: `${pct(T.lim, T.ore)} of ore` },
        { label: "Saprolite", value: n0(T.sap), unit: "WMT", sub: `${pct(T.sap, T.ore)} of ore` },
        { label: "Waste", value: n0(T.waste), unit: "WMT", sub: "includes topsoil" },
        { label: "Stripping Ratio", value: n2(T.waste / T.ore), unit: ": 1", sub: "waste ÷ ore" },
        { label: "Ore per Day", value: n0(T.ore / T.days), unit: "WMT", sub: best ? `peak ${best.label} ${n0(best.o.ore / best.days)}` : "" },
        { label: "Trips", value: n0(T.trips), sub: `avg ${n0(T.trips / T.days)} per day` }]),
      h("div", { class: "cgrid" },
        panelT("Monthly Material Movement", `${who} · WMT per month · click a month to filter`, "",
          bars(PM, F.material === "all" ? [{ name: "Ore", color: C[0], get: (m) => m.o.ore }, { name: "Waste", color: C[1], get: (m) => m.o.waste }] : [{ name: matName(F.material), color: C[0], get: (m) => mv(m.o) }], "WMT", n0, null, opt),
          legend(F.material === "all" ? [[C[0], "Ore"], [C[1], "Waste"]] : [[C[0], matName(F.material)]])),
        panelT("Ore Mined by Type", `${who} · WMT per month`, "", lines(PM, [{ name: "Limonite", color: C[0], get: (m) => m.o.lim }, { name: "Saprolite", color: C[1], get: (m) => m.o.sap }, { name: "Total Ore", color: C[2], get: (m) => m.o.ore }], "WMT", n0, opt),
          legend([[C[0], "Limonite"], [C[1], "Saprolite"], [C[2], "Total Ore"]])),
        panelT("Stripping Ratio", `${who} · waste ÷ ore; blank where no ore was mined`, "", lines(PM, [{ name: "Ratio", color: C[2], get: (m) => sr(m.o) }], "", n2, opt)),
        panelT("Daily Averages", `${who} · WMT per calendar day`, "", bars(PM, [{ name: "Ore", color: C[0], get: (m) => m.o.ore / m.days }, { name: "Waste", color: C[1], get: (m) => m.o.waste / m.days }], "WMT/day", n0, null, opt),
          legend([[C[0], "Ore per day"], [C[1], "Waste per day"]]))),
      section("Monthly Summary", `${who} · WMT per month`, null, h("div", { class: "tbl" }, h("table", { class: "rep-t small" },
        h("thead", {}, h("tr", {}, ["Month", "Days", "Limonite", "Saprolite", "Total ore", "Waste", "Material moved", "Stripping ratio", "Ore / day", "Waste / day", "Trips / day"].map((x, i) => h("th", { class: i ? "r" : "" }, x)))),
        h("tbody", {}, PM.map((m) => h("tr", { class: F.month === m.p ? "pick" : "", onclick: () => pick(m) }, [m.label, m.days, n0(m.o.lim), n0(m.o.sap), n0(m.o.ore), n0(m.o.waste), n0(m.o.ore + m.o.waste), n2(sr(m.o)), n0(m.o.ore / m.days), n0(m.o.waste / m.days), n0(m.o.trips / m.days)].map((x, i) => h("td", { class: i ? "r" : "" }, String(x)))))),
        h("tfoot", {}, h("tr", {}, [F.month ? "Selected month" : "Year to date", T.days, n0(T.lim), n0(T.sap), n0(T.ore), n0(T.waste), n0(T.ore + T.waste), n2(T.waste / T.ore), n0(T.ore / T.days), n0(T.waste / T.days), n0(T.trips / T.days)].map((x, i) => h("th", { class: i ? "r" : "" }, String(x)))))))),
      h("p", { class: "muted small" }, "Days = calendar days of the month (to today for the current month). Waste includes topsoil. Stripping ratio = waste WMT ÷ ore WMT."));
  };
  root.append(h("div", { class: "dash" }, body)); draw(); onYear(root, draw);
  DB.subscribe((t) => { if (root.isConnected && t === "mpd_production") draw(); });
}
