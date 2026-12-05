// Screens. Phase 1: Mine Production data entry (trip tickets, booklets, monthly production) and the master data they depend on.
import { supplyPage } from "./fuel.js";
import { SCHEMA } from "./schema.js";
import * as DB from "./db.js";
import * as Sync from "./sync.js";
import * as Auth from "./auth.js";
import { h, card, btn, chip, toast, sheet, confirmBox } from "./ui.js";
import { listView } from "./list.js";
import { S as SC } from "./fields.js";
import { formSheet, show } from "./forms.js";
import { importSheet } from "./imp.js";
import { labelOf, nomDone } from "./rules.js";
import { today, n0, cap, MONTHS } from "./util.js";
import { VERSION } from "./config.js";
import { summary, canSeeRates, lateList, shiftTypeOn, ticketIncentives } from "./incentive.js";
import { n2 } from "./util.js";
import { ongoing, completed } from "./laytime.js";
import { craftsView } from "./crafts.js";
import { usersPage } from "./users.js";
import { productionCharts, monthly, kpiCards, bars, panelT, seg, C, yearNow, onYear, monthLabel } from "./prodcharts.js";
import { fifo } from "./fuel.js";
import { equipmentPage } from "./eur.js";
import { dailyLaytime, completedList, completeDialog } from "./laytimeui.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);

export function home(root, go) {
  const body = h("div", {}); let view = pref("home_view", "l");
  const draw = () => {
    const Y = yearNow(), t = today(), n = DB.live("trip_ticket").filter((r) => r.prod_date === t).length;
    const fuel = DB.live("fuel_txn"), F = fifo(fuel), use = fuel.filter((r) => r.txn_type === "Issuance" && String(r.txn_date).startsWith(Y));
    const fl = use.reduce((a, r) => a + (+r.liters || 0), 0), fc = use.reduce((a, r) => a + (F.cost[r.id]?.cost || 0), 0);
    const { M } = monthly(Y), ore = M.reduce((a, m) => a + m.all.ore, 0), waste = M.reduce((a, m) => a + m.all.waste, 0);
    const eur = DB.live("eur").filter((r) => String(r.eur_date).startsWith(Y)), eh = eur.reduce((a, r) => a + (+r.actual_hours || 0), 0), eu = new Set(eur.map((r) => r.unit_id)).size;
    const ships = DB.live("nomination").filter((r) => r.state === "completed" && String(r.completed_at || r.sailed_at || r.nomination_date || "").startsWith(Y)), bl = ships.reduce((a, r) => a + (+r.bl_qty_wmt || 0), 0);
    const tile = (lbl, big, sub, to, mod) => h("div", { class: "card", onclick: () => { if (mod) setPref(mod[0], mod[1]); go(to); } }, h("div", { class: "lbl" }, lbl), h("div", { class: "big" }, big), h("div", { class: "muted small" }, sub));
    const fm = {}; for (const r of use) { const k = r.txn_date.slice(0, 7), o = fm[k] ||= { l: 0, c: 0 }; o.l += +r.liters || 0; o.c += F.cost[r.id]?.cost || 0; }
    body.replaceChildren(
      h("div", { class: "home-grid" },
        tile(`Ore mined ${Y}`, n0(ore) + " WMT", `waste ${n0(waste)} WMT · strip ratio ${ore ? n2(waste / ore) : "–"}`, "production", ["mm_mod", "monthly"]),
        tile(`Shipments ${Y}`, String(ships.length), `${n0(bl)} WMT on B/L`, "smd"),
        tile(`Fuel issued ${Y}`, n0(fl) + " L", `FIFO ₱${n0(fc)} · ${fl ? n2(fc / fl) : "–"} PHP/L`, "scm", ["fuel_sub", "dash"]),
        tile(`Equipment ${Y}`, n0(eh) + " h", `${eu} units with EUR records`, "equipment"),
        tile("Today", String(n) + " tickets", `${Sync.status.pending} waiting to send`, "production", ["mm_mod", "entry"])),
      Object.keys(fm).length ? h("div", { class: "cgrid" }, panelT(`Fuel per month, ${Y}`, "Click a month to open the fuel dashboard for that month", seg([["l", "Litres"], ["c", "Cost"]], view, (v) => { view = v; setPref("home_view", v); draw(); }),
        bars(Object.keys(fm).sort().map((k) => ({ label: monthLabel(k).slice(0, 3), k, o: fm[k] })), [{ name: view === "c" ? "FIFO cost" : "Litres", color: C[0], get: (m) => (view === "c" ? m.o.c : m.o.l) }], view === "c" ? "PHP" : "L", n0, null,
          { onPick: (m) => { const [y, mo] = m.k.split("-").map(Number); setPref("fueld_from", `${m.k}-01`); setPref("fueld_to", `${m.k}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`); setPref("fuel_sub", "dash"); go("scm"); } })),
        M.length ? panelT(`Ore mined per month, ${Y}`, "WMT, all contractors", "", bars(M, [{ name: "Ore", color: C[1], get: (m) => m.all.ore }, { name: "Waste", color: C[2], get: (m) => m.all.waste }], "WMT", n0, null,
          { onPick: () => { setPref("mm_mod", "monthly"); go("production"); } })) : "") : "",
      h("div", { class: "tiles" }, btn("New trip ticket", () => { setPref("mm_mod", "entry"); go("production"); setTimeout(() => document.querySelector("[data-new]")?.click(), 50); }, "primary big"),
        btn("Trip tickets", () => { setPref("mm_mod", "entry"); go("production"); }, "big"), btn("Fuel transactions", () => { setPref("fuel_sub", "txn"); go("scm"); }, "big"), btn("Master data", () => go("master"), "big")));
    const setup = ["equipment_unit", "mining_area", "stock_pile"].filter((x) => !DB.live(x).length);
    if (setup.length) body.append(card("Set up first", h("p", {}, "Trip tickets need these registers. Import or add them under Master data: "), h("p", {}, h("b", {}, setup.map((x) => SC(x).title).join(", ")))));
  };
  root.append(h("div", { class: "dash" }, body)); draw(); onYear(root, draw);
}

function ticketEntry(root) {
  const date = h("input", { type: "date", value: pref("date", today()), onchange: () => { setPref("date", date.value); fillShifts(); redraw(); } });
  const shift = h("select", { onchange: () => { setPref("shift_id", shift.value); redraw(); } });
  const fillShifts = () => { const st = shiftTypeOn(date.value), cur = pref("shift_id", ""), xs = DB.live("shift_slot").filter((s) => s.active !== false && (!st || s.shift_type_id === st))
      .sort((a, b) => String(a.shift_type_id).localeCompare(String(b.shift_type_id)) || (a.sort_order ?? 9) - (b.sort_order ?? 9));
    shift.replaceChildren(h("option", { value: "" }, "All shifts"), ...xs.map((s) => h("option", { value: s.id, selected: s.id === cur }, `${s.name}${st ? "" : " (" + (DB.get("shift_type", s.shift_type_id)?.name || "") + ")"}`)));
    if (cur && !xs.some((s) => s.id === cur)) shift.value = ""; };
  fillShifts();
  const sum = h("div", { class: "sumline" }), box = h("div", {});
  const rows = () => DB.live("trip_ticket").filter((r) => r.prod_date === date.value && (!shift.value || r.shift_id === shift.value));
  const gaps = (rs) => {   // missing numbers inside each booklet's run for the shift
    const by = {}; rs.forEach((r) => (by[r.booklet_id || "-"] ||= []).push(r.ticket_no));
    return Object.values(by).flatMap((ns) => { ns.sort((a, b) => a - b); const o = []; for (let i = ns[0]; i <= ns.at(-1); i++) if (!ns.includes(i)) o.push(i); return o; });
  };
  const last = () => DB.live("trip_ticket").sort((a, b) => b.ticket_no - a.ticket_no)[0];
  const defaults = () => ({ prod_date: date.value, shift_id: shift.value || null, ticket_no: (last()?.ticket_no || 0) + 1 });
  const money = canSeeRates(), inc = new Map(), ic = (r, k) => { if (!inc.has(r.id)) inc.set(r.id, ticketIncentives(r)); const x = inc.get(r.id)[k]; return x == null ? "" : n2(x); };
  const redraw = () => {
    inc.clear();
    const rs = rows(), live = rs.filter((r) => r.ticket_state !== "void"), g = gaps(rs);
    sum.replaceChildren(h("b", {}, `${live.length} ticket(s)`), ` · ${n0(live.reduce((s, r) => s + (+r.wmt || 0), 0))} WMT`, rs.length - live.length ? ` · ${rs.length - live.length} void` : "",
      !shiftTypeOn(date.value) ? h("span", { class: "badtxt" }, " · no shift type recorded for this date (HRA → Daily shift scheme)") : "",
      g.length ? h("span", { class: "badtxt" }, ` · missing no. ${g.slice(0, 12).join(", ")}${g.length > 12 ? "…" : ""}`) : "");
    box.replaceChildren(listView("trip_ticket", { rows, sort: (a, b) => a.ticket_no - b.ticket_no, defaults, next: true, imp: { skip: ["booklet_id", "shift_type_id", "wmt", "haul_route_id", "late_receipt", "encoded_by"], rows: [], note: "Ticket numbers must be unique. DT and BH are matched by unit number; source and destination by name. TF, haul route and shift type are filled in by the app." },
      virtual: money ? [{ l: "Hauling inc. (PHP)", get: (r) => ic(r, "haul") }, { l: "Loading inc. (PHP)", get: (r) => ic(r, "load") }, { l: "Receiving inc. (PHP)", get: (r) => ic(r, "recv") }] : [],
      form: { keep: ["prod_date", "shift_id", "activity_id", "material_id", "source_id", "dest_id", "truck_id", "driver_id", "loader_id", "loader_op_id", "receiver_id", "receiver_op_id", "material_type_id", "class_id"],
        afterNext: (cs) => { cs.ticket_no.set((last()?.ticket_no || 0) + 1); } },
      onDraw: () => {} }));
  };
  root.append(card("Trip tickets", h("div", { class: "bar" }, date, shift, btn("Booklets", () => bookletSheet()), btn("Late receipts", () => lateSheet())), sum, box)); redraw();
  DB.subscribe((t) => { if (root.isConnected && t === "trip_ticket") redraw(); });
}
function bookletSheet() { const c = sheet("Ticket booklets", listView("ticket_booklet", { imp: { note: "One row per booklet: first and last ticket number." } }), [{ label: "Close", onclick: (cl) => cl() }]); }

/** Material Movement: trip tickets, their summary and the monthly production */
export function production(root) {
  const mods = [["entry", "Trip tickets"], ["monthly", "Monthly production"]], tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => { const m = pref("mm_mod", "entry"), pane = h("div", {});
    tabs.replaceChildren(...mods.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("mm_mod", k); draw(); } }, l)));
    body.replaceChildren(pane); ({ entry: ticketEntry, monthly: monthlyProduction }[m] || ticketEntry)(pane); };
  root.append(tabs, body); draw();
}
function monthlyProduction(root) {
  productionCharts(root);
  root.append(card("Monthly production", h("p", { class: "muted" }, "One row per month and operator (CPC, MMO), with mining area or tenement when known; leave both blank for a site total. Limonite and saprolite add up from the pit routes, and ore total from the classes, unless you type them."),
    listView("mpd_production", { sort: (a, b) => b.period.localeCompare(a.period), canDelete: true,
      imp: { rows: Array.from({ length: 12 }, (_, i) => ({ period: `2026-${String(i + 1).padStart(2, "0")}` })), note: "Month must be YYYY-MM. Give a mining area or a tenement, or leave both blank for a site total." } })));
}

const BASE_DEPTS = [["Master data", "Core"], ["Shared", "Shared"], ["SMD", "SMD"], ["MPD", "MPD"], ["EMD", "EMD"], ["SCM", "SCM"], ["HRA", "HRA"], ["ENV and MPE", "ENV / MPE"]];
const gkey = (code) => (code === "ENV" || code === "MPE" ? "ENV and MPE" : code);
/** the departments to choose from, read from the Department table (ENV and MPE share one group); Core and Shared are not departments */
const deptChoices = () => { const out = [], seen = new Set();
  for (const r of DB.live("department").filter((x) => x.active !== false).sort((a, b) => (a.sort_order ?? 99) - (b.sort_order ?? 99))) {
    const k = gkey(r.code); if (!k || seen.has(k)) continue; seen.add(k); out.push([k, k === "ENV and MPE" ? "ENV / MPE · Environment, Mine Engineering and Planning" : `${r.code} · ${r.name}`]); }
  return out.length ? out : BASE_DEPTS.slice(2); };
/** tabs: the fixed ones, plus any department that now holds a table (e.g. a table an admin added under Finance) */
const DEPTS_NOW = () => { const t = [...BASE_DEPTS], have = new Set(t.map((x) => x[0]));
  for (const [k, l] of deptChoices()) if (!have.has(k) && inGroup(k).length) t.push([k, l.split(" · ")[0]]);
  for (const n of Object.keys(SCHEMA)) { const k = SC(n).group; if (k && !have.has(k) && !t.some((x) => x[0] === k) && k !== "Spare" && inGroup(k).length) t.push([k, k]); }
  return t; };
const OFF = new Set(["fuel_move", "fuel_txn", "bh_shift_log", "shift_lineup", "shift_log", "shift_lock", "sof_event", "lct_trip", "draft_survey_report", "craft_deployment", "craft_sof", "craft_rob", "craft_engine_log"]);   // set aside for now; the SMD daily inputs live in the SMD module, not Master data
// A deleted table is only taken out of Master data (a marker row in field_def); the server table itself stays, so it can be restored.
const removedDef = (t) => DB.live("field_def").find((d) => d.tbl === t && d.key === "__removed");
const isRemoved = (t) => !!removedDef(t);
const isPurged = (t) => /\bpurged\b/.test(removedDef(t)?.flags || "");   // permanently deleted: no restore, never shown again
const isSpare = (n) => /^user_table_/.test(n);
const inGroup = (g) => Object.keys(SCHEMA).filter((n) => SC(n).group === g && !OFF.has(n) && !isRemoved(n) && (!["hauling_incentive", "operator_incentive"].includes(n) || canSeeRates()));
const isAdmin = () => Auth.role() === "admin";
/** admin: add a table (claims a free slot) or rename / move an existing one */
function tableSheet(t, g, redraw) {
  const cur = t ? SC(t) : null, name = h("input", { type: "text", value: cur?.title || "", placeholder: "Table name" });
  const opts = [...deptChoices(), ["Master data", "Core (not a department)"], ["Shared", "Shared (not a department)"]];
  const want = cur?.group || g, dept = h("select", {}, opts.map(([k, l]) => h("option", { value: k, selected: k === want }, l)));
  const body = h("div", { class: "form" }, h("label", { class: "fld" }, h("span", {}, "Table name"), name), h("label", { class: "fld" }, h("span", {}, "Department (from the Department table)"), dept),
    t ? null : h("p", { class: "muted" }, "A new table starts with a Name and Active field. Use Fields to add more."));
  return sheet(t ? "Rename table" : "Add table", body, [{ label: "Cancel", onclick: (c) => c() }, { label: "Save", cls: "primary", onclick: async (close) => {
    const title = name.value.trim(); if (!title) return toast("Enter a table name", true);
    const clash = Object.keys(SCHEMA).some((n) => n !== t && !isRemoved(n) && !OFF.has(n) && (isSpare(n) ? SC(n).claimed : true) && SC(n).title.toLowerCase() === title.toLowerCase());
    if (clash) return toast("A table with that name already exists", true);
    let id = t;
    if (!id) { id = Object.keys(SCHEMA).filter(isSpare).find((n) => !SC(n).claimed); if (!id) return toast("All 12 custom slots are used. Delete an unused custom table first.", true); }
    const ex = DB.live("field_def").find((d) => d.tbl === id && d.key === "__table");
    await DB.save("field_def", { tbl: id, key: "__table", label: title, opts: dept.value, hidden: false }, ex || null);
    setPref("mgroup", dept.value); setPref("master", id); close(); toast(t ? "Table renamed" : "Table added"); redraw();
  } }]);
}
/** a department page: sub-tabs of daily lists, or a note while it is being set up */
function deptPage(root, key, title, mods, note) {
  if (!mods.length) return root.append(card(title, h("p", { class: "muted" }, note)));
  const tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => { const m = pref(key, mods[0][0]); tabs.replaceChildren(...mods.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref(key, k); draw(); } }, l)));
    const t = (mods.find((x) => x[0] === m) || mods[0])[0], pane = h("div", {}); body.replaceChildren(pane);
    pane.append(card(SC(t).title, listView(t, { next: true }))); };
  root.append(tabs, body); draw();
  if (note) root.append(h("p", { class: "muted small" }, note));
}
export const equipment = (root) => equipmentPage(root);
export const supply = (root) => supplyPage(root);
export const manpower = (root) => deptPage(root, "mp_mod", "Manpower", [["shift_day", "Daily shift scheme"]], "Attendance and rosters will be added here.");
export function master(root) {
  const usersTab = () => h("button", { class: pref("mgroup", "") === "Users" ? "on" : "", onclick: () => { setPref("mgroup", "Users"); root.replaceChildren(); master(root); } }, "Users");
  if (pref("mgroup", "") === "Users") {   // user enrollment sits beside the data groups
    root.append(h("div", { class: "tabs" }, DEPTS_NOW().map(([k, l]) => h("button", { onclick: () => { setPref("mgroup", k); setPref("master", inGroup(k)[0]); root.replaceChildren(); master(root); } }, l)), usersTab()));
    return usersPage(root);
  }
  let g = pref("mgroup", "Master data"); if (!inGroup(g).length) g = "Master data";
  const names = inGroup(g); let t = pref("master", names[0]); if (!names.includes(t)) t = names[0];
  const redraw = () => { root.replaceChildren(); master(root); };
  const gtabs = h("div", { class: "tabs" }, DEPTS_NOW().map(([k, l]) => h("button", { class: k === g ? "on" : "", onclick: () => { setPref("mgroup", k); setPref("master", inGroup(k)[0]); redraw(); } }, l)), usersTab());
  const ttabs = h("div", { class: "tabs sub" }, names.map((m) => h("button", { class: m === t ? "on" : "", onclick: () => { setPref("master", m); redraw(); } }, SC(m).title)));
  const imp = !t ? null : { equipment_unit: "Equipment Model links a truck to its WMT and BCM per trip (Truck factors).", truck_factor: "One row per truck model, source and material. DT applies to every dump truck (HOWO 371 and HOWO EURO II).", haul_route: "One row per source, material and destination. Haul class is set from the distance: over 3 km is Long haul, 3 km or less is Short haul." }[t];
  const admin = !isAdmin() ? null : h("div", { class: "row", style: "gap:8px;margin:6px 0;flex-wrap:wrap" },
    btn("Add table", () => tableSheet(null, g, redraw)),
    !t ? null : btn("Rename table", () => tableSheet(t, g, redraw)),
    t === "hauling_incentive" && canSeeRates() ? btn("Driver summary", () => driverSummary(), "primary") : null,
    !t ? null : btn("Delete this table", async () => {
      const n = DB.live(t).length;
      if (!(await confirmBox(`Delete the table "${SC(t).title}"${n ? ` and its ${n} row${n > 1 ? "s" : ""}` : ""}? It disappears from Master data. Anything that uses it will show blanks. ${isSpare(t) ? "This cannot be undone." : "You can bring the table back later, but not its rows."}`, "Delete table"))) return;
      for (const r of DB.live(t)) await DB.softDelete(t, r);
      if (isSpare(t)) for (const d of DB.live("field_def").filter((x) => x.tbl === t)) await DB.softDelete("field_def", d);   // frees the slot
      else await DB.save("field_def", { tbl: t, key: "__removed", label: "__removed", hidden: true }, removedDef(t) || null);
      setPref("master", ""); toast("Table deleted"); redraw();
    }, "danger"),
    (() => { const gone = Object.keys(SCHEMA).filter((n) => SC(n).group === g && isRemoved(n) && !isPurged(n));
      return gone.length ? h("span", { class: "row", style: "gap:6px;align-items:center;flex-wrap:wrap" }, h("span", { class: "muted" }, "Deleted tables:"), gone.map((n) => h("span", { class: "row", style: "gap:4px" },
        btn(`Restore ${SC(n).title}`, async () => { await DB.softDelete("field_def", removedDef(n)); toast("Table restored"); redraw(); }),
        btn("Delete permanently", async () => {
          if (!(await confirmBox(`Delete "${SC(n).title}" permanently? It leaves this list for good and its added fields and layout are removed. This cannot be undone.`, "Delete permanently"))) return;
          for (const d of DB.live("field_def").filter((x) => x.tbl === n && x.key !== "__removed")) await DB.softDelete("field_def", d);
          await DB.save("field_def", { label: "__removed", hidden: true, flags: "purged" }, removedDef(n)); toast("Table deleted permanently"); redraw();
        }, "danger")))) : null; })());
  root.append(card("Master data", gtabs, ttabs, admin, names.length ? listView(t, { imp: { note: imp }, ...(t === "shift_day" ? { defaults: nextShiftDay, sort: (a, b) => b.shift_date.localeCompare(a.shift_date) } : {}) }) : h("p", { class: "muted" }, "No tables in this department.")));
}

export function more(root, go, signOut) {
  root.append(card("Master data", h("p", { class: "muted" }, "Lists the app picks from: equipment, people, places, materials, routes, rates and vessels."), h("div", { class: "bar" }, btn("Open master data", () => go("master"), "primary"))));
  if (isAdmin()) root.append(card("Users and access", h("p", { class: "muted" }, "Enroll people, set roles and turn access off or on."), h("div", { class: "bar" }, btn("Open user enrollment", () => { setPref("mgroup", "Users"); go("master"); }, "primary"))));
  const st = Sync.status, box = h("div", {});
  const draw = async () => {
    const o = await Sync.counts(), failed = o.filter((x) => x.failed);
    box.replaceChildren(h("div", { class: "kv" }, h("div", {}, h("span", {}, "Signed in as"), h("b", {}, Auth.session()?.user?.email || "–")), h("div", {}, h("span", {}, "Role"), h("b", {}, cap(Auth.role() || "–"))),
      h("div", {}, h("span", {}, "Waiting to send"), h("b", {}, String(st.pending))), h("div", {}, h("span", {}, "Last sync"), h("b", {}, st.last ? st.last.toLocaleTimeString() : "–")), h("div", {}, h("span", {}, "Version"), h("b", {}, VERSION))),
      st.error ? h("p", { class: "badtxt" }, st.error) : null,
      failed.length ? h("div", { class: "errs" }, h("b", {}, `${failed.length} entr${failed.length > 1 ? "ies" : "y"} the server refused:`), failed.slice(0, 10).map((x) => h("div", {}, `${SC(x.table).title}: ${labelOf(x.table, DB.get(x.table, x.id)) || x.id} — ${x.err}`)), btn("Try again", async () => { await Sync.retryFailed(); draw(); })) : null,
      h("div", { class: "bar" }, btn("Sync now", async () => { await Sync.run(); draw(); }), btn("Repair app files", async () => { if (!(await confirmBox("Clear the app files stored on this device and load the latest version? Your records and sign-in are kept.", "Repair"))) return; try { for (const r of (await navigator.serviceWorker?.getRegistrations()) || []) await r.unregister(); for (const k of (await caches?.keys()) || []) await caches.delete(k); } catch {} location.reload(); }), btn("Reload all from server", async () => { if (!(await confirmBox("Read every table again from the server? Entries not yet sent are kept.", "Reload"))) return; await Sync.reloadAll(); draw(); toast("Reloaded from the server"); }), btn("Check for update", async () => { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); toast("Checked. A new version loads by itself."); }), btn("Sign out", signOut, "danger")));
  };
  root.append(card("Account and sync", box)); draw();
}

/** hauling incentive per driver for a period (shift date). Received tickets only; a late receipt counts once the OM approves it. */
function driverSummary() {
  const cuts = DB.live("hr_cutoff").filter((c) => c.period_start && c.period_end).sort((a, b) => b.period_start.localeCompare(a.period_start));
  const d0 = today(), m0 = d0.slice(0, 8) + "01";
  const from = h("input", { type: "date", value: cuts[0]?.period_start || m0 }), to = h("input", { type: "date", value: cuts[0]?.period_end || d0 });
  const cut = cuts.length ? h("select", { onchange: () => { const c = cuts.find((x) => x.id === cut.value); if (c) { from.value = c.period_start; to.value = c.period_end; draw(); } } },
    h("option", { value: "" }, "Payroll cutoff…"), cuts.map((c) => h("option", { value: c.id }, `${c.period_start} to ${c.period_end}`))) : null;
  const out = h("div", {});
  const name = (id) => DB.get("hr_person", id)?.full_name || id;
  const draw = () => {
    const { rows, issues } = summary(from.value, to.value);
    rows.sort((a, b) => name(a.driver_id).localeCompare(name(b.driver_id)));
    const tot = rows.reduce((s, r) => ({ long: s.long + r.long, short: s.short + r.short, amount: s.amount + r.amount }), { long: 0, short: 0, amount: 0 });
    out.replaceChildren(
      rows.length ? h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Driver", "Long haul trips", "Short haul trips", "Trips", "Incentive (PHP)"].map((x) => h("th", {}, x)))),
        h("tbody", {}, rows.map((r) => h("tr", {}, h("td", {}, name(r.driver_id)), h("td", {}, String(r.long)), h("td", {}, String(r.short)), h("td", {}, String(r.long + r.short)),
          h("td", {}, n2(r.amount) + (r.norate ? ` (${r.norate} trip${r.norate > 1 ? "s" : ""} without rate)` : ""))))),
        h("tfoot", {}, h("tr", {}, h("th", {}, "Total"), h("th", {}, String(tot.long)), h("th", {}, String(tot.short)), h("th", {}, String(tot.long + tot.short)), h("th", {}, n2(tot.amount)))))) : h("p", { class: "muted" }, "No counted trips in this period."),
      issues.length ? h("div", {}, h("h4", {}, `Not counted (${issues.length})`), h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Ticket", "Date", "Shift", "Driver", "Reason"].map((x) => h("th", {}, x)))),
        h("tbody", {}, issues.map(({ t, why }) => h("tr", {}, h("td", {}, String(t.ticket_no)), h("td", {}, t.prod_date), h("td", {}, DB.get("shift_slot", t.shift_id)?.name || "–"), h("td", {}, t.driver_id ? name(t.driver_id) : "–"), h("td", {}, why))))))) : "");
  };
  from.onchange = to.onchange = draw;
  sheet("Hauling incentive by driver", h("div", {}, h("div", { class: "bar" }, cut, "From", from, "To", to), h("p", { class: "muted" }, "Per received trip, by the route's class and the rate in force on the shift date. Night shift trips after midnight count on the shift date."), out), [{ label: "Close", onclick: (c) => c() }]);
  draw();
}

/** a new day row starts on the day after the last one, with the same scheme */
function nextShiftDay() {
  const last = DB.live("shift_day").sort((a, b) => b.shift_date.localeCompare(a.shift_date))[0];
  if (!last) return { shift_date: today(), reason: "Normal" };
  const d = new Date(last.shift_date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1);
  return { shift_date: d.toISOString().slice(0, 10), shift_type_id: last.shift_type_id, reason: last.reason || "Normal" };
}

/** received tickets checked against the Daily shift scheme: after the shift end, or a day with no scheme recorded. Tap a ticket to approve (OM or admin). */
function lateSheet() {
  const d0 = today(), from = h("input", { type: "date", value: d0.slice(0, 8) + "01" }), to = h("input", { type: "date", value: d0 }), out = h("div", {});
  const name = (id) => DB.get("hr_person", id)?.full_name || "–";
  const draw = () => {
    const xs = lateList(from.value, to.value);
    out.replaceChildren(xs.length ? h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Ticket", "Date", "Shift", "Driver", "Received", "Deadline", "Status"].map((x) => h("th", {}, x)))),
      h("tbody", {}, xs.map(({ t, end, scheme }) => h("tr", { onclick: () => formSheet("trip_ticket", t, { onSaved: draw }) }, h("td", {}, String(t.ticket_no)), h("td", {}, t.prod_date), h("td", {}, DB.get("shift_slot", t.shift_id)?.name || "–"),
        h("td", {}, name(t.driver_id)), h("td", {}, String(t.time_received || "–").replace("T", " ").slice(0, 16)), h("td", {}, end ? end.replace("T", " ") : "–"),
        h("td", { class: !scheme || !end || !t.late_ok ? "badtxt" : "" }, !scheme ? "No shift scheme for this day" : !end ? `Shift not in ${scheme}` : !t.time_received ? "No received time" : t.late_ok ? "Late, approved" : "Late, waiting for OM approval"))))))
      : h("p", { class: "muted" }, "No late or unchecked receipts in this period."));
  };
  from.onchange = to.onchange = draw;
  sheet("Late receipts", h("div", {}, h("div", { class: "bar" }, "From", from, "To", to), h("p", { class: "muted" }, "Checked against Master data → HRA → Daily shift scheme and the shift's end time. Night shift trips after midnight count on the shift date."), out), [{ label: "Close", onclick: (c) => c() }]);
  draw();
}

/** SMD daily entry: pick the shipment and the day, then key SOF events, LCT trips and the daily draft survey. Rows carry the shipment and date by default. */
function smdEntry(root, changed) {
  const noms = [...ongoing(), ...(["admin", "om"].includes(Auth.role()) ? completed() : [])].sort((a, b) => String(b.eta || b.nomination_date || "").localeCompare(String(a.eta || a.nomination_date || "")) || String(b.shipment_no).localeCompare(String(a.shipment_no)));
  const vname = (n) => DB.get("vessel", n.vessel_id)?.name || "";
  const nom = h("select", { onchange: () => { setPref("smd_nom", nom.value); redraw(); } }, noms.length ? null : h("option", { value: "" }, "No nominations yet"),
    noms.map((n) => h("option", { value: n.id, selected: n.id === pref("smd_nom", noms[0]?.id) }, `${n.shipment_no} · ${vname(n)}${nomDone(n.id) ? " · completed" : ""}`)));
  const TABS = [["sof_event", "SOF events"], ["lct_trip", "LCT trips"], ["draft_survey_report", "Draft survey"]];
  const tabs = h("div", { class: "tabs sub" }), sum = h("div", { class: "sumline" }), box = h("div", {}), status = h("span", { class: "row", style: "gap:8px;align-items:center" });
  const day = (ts) => String(ts || "").slice(0, 10);
  const mine = (t) => DB.live(t).filter((r) => r.nomination_id === nom.value);
  const rowsOf = { sof_event: () => mine("sof_event"), lct_trip: () => mine("lct_trip"), draft_survey_report: () => mine("draft_survey_report") };   // everything of the shipment; filter in the column headers
  const baseDay = () => { const l = mine("sof_event").map((r) => day(r.event_end || r.event_time)).sort().at(-1) || mine("lct_trip").map((r) => r.trip_date).sort().at(-1); return l || today(); };
  const lastOf = (t, k) => mine(t).sort((a, b) => String(b[k] || "").localeCompare(String(a[k] || "")))[0];
  const defs = {
    sof_event: () => { const l = rowsOf.sof_event().sort((a, b) => String(b.event_time).localeCompare(String(a.event_time)))[0]; return { nomination_id: nom.value, event_time: l?.event_end || l?.event_time || baseDay() + "T00:00" }; },
    lct_trip: () => ({ nomination_id: nom.value, trip_date: baseDay(), craft_id: lastOf("lct_trip", "trip_date")?.craft_id || null, tug_id: lastOf("lct_trip", "trip_date")?.tug_id || null, loading_point_id: lastOf("lct_trip", "trip_date")?.loading_point_id || null }),
    draft_survey_report: () => ({ nomination_id: nom.value, survey_as_of: (day(lastOf("draft_survey_report", "survey_as_of")?.survey_as_of) || baseDay()) + "T18:00", report_no: Math.max(0, ...mine("draft_survey_report").map((r) => +r.report_no || 0)) + 1 }),
  };
  const sorts = { sof_event: (a, b) => String(a.event_time).localeCompare(String(b.event_time)), lct_trip: (a, b) => String(a.loading_start || a.trip_ticket_no).localeCompare(String(b.loading_start || b.trip_ticket_no)), draft_survey_report: (a, b) => (+a.report_no || 0) - (+b.report_no || 0) };
  const keep = { sof_event: ["nomination_id", "event_time"], lct_trip: ["nomination_id", "trip_date", "craft_id", "tug_id", "loading_point_id"], draft_survey_report: ["nomination_id"] };
  const n = (x) => (+x || 0);
  const redraw = () => {
    const t = pref("smd_tab", "sof_event");
    tabs.replaceChildren(...TABS.map(([k, l]) => h("button", { class: k === t ? "on" : "", onclick: () => { setPref("smd_tab", k); redraw(); } }, l)));
    if (!nom.value) { sum.replaceChildren(); return box.replaceChildren(h("p", { class: "muted" }, DB.live("nomination").length ? "No ongoing shipments. Completed shipments are under Completed." : "Add the vessel nomination first under Master data → SMD → Nomination.")); }
    [...nom.options].forEach((o) => { const x = DB.get("nomination", o.value); if (x) o.textContent = `${x.shipment_no} · ${vname(x)}${nomDone(x.id) ? " · completed" : ""}`; });
    const nm = DB.get("nomination", nom.value), om = ["admin", "om"].includes(Auth.role());
    status.replaceChildren(h("span", { class: "chip" }, nomDone(nm?.id) ? "Completed" : "Ongoing"), om && nm && !nomDone(nm.id) ? btn("Complete", () => completeDialog(nm.id, changed), "primary") : "");
    sumUp();
    box.replaceChildren(listView(t, { rows: rowsOf[t], sort: sorts[t], defaults: defs[t], next: true, colFilter: true, form: { keep: keep[t] }, imp: { note: "Shipment is matched by its shipment number; craft, tug and loading point by name." } }));
  };
  const sumUp = () => {
    if (!nom.value) return;
    const trips = rowsOf.lct_trip(), open = mine("lct_trip").filter((r) => r.loading_start && !r.return_arrival && !r.cast_off).length, ds = mine("draft_survey_report");
    sum.replaceChildren(h("b", {}, `${rowsOf.sof_event().length} SOF event(s)`), ` · ${trips.length} LCT trip(s), ${n0(trips.reduce((s, r) => s + n(r.tl_cpc) + n(r.tl_mmo), 0))} truckloads`,
      open ? h("span", { class: "badtxt" }, ` · ${open} LCT trip(s) not yet back`) : "",
      ` · Loaded to date ${n0(ds.reduce((s, r) => s + n(r.loaded_today_wmt), 0))} WMT`);
  };
  root.append(card("SMD daily entry", h("div", { class: "bar" }, nom, status), tabs, sum, box)); redraw();
  DB.subscribe((t) => { if (root.isConnected && ["sof_event", "lct_trip", "draft_survey_report"].includes(t)) sumUp(); });   // the table redraws itself in place and keeps its scroll
}

/** SMD module: daily entry, daily laytime of the ongoing shipments, and the completed shipments with their final reports */
export function smd(root) {
  const mods = [["entry", "Daily entry"], ["laytime", "Daily laytime"], ["done", "Completed"], ["crafts", "Sea crafts"]], tabs = h("div", { class: "tabs" }), body = h("div", {});
  const draw = () => {
    const m = pref("smd_mod", "entry"), pane = h("div", {});
    tabs.replaceChildren(...mods.map(([k, l]) => h("button", { class: k === m ? "on" : "", onclick: () => { setPref("smd_mod", k); draw(); } }, l)));
    body.replaceChildren(pane); ({ entry: smdEntry, laytime: dailyLaytime, done: completedList, crafts: craftsView })[m](pane, draw);
  };
  root.append(tabs, body); draw();
}
