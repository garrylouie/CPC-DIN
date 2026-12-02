// Screens. Phase 1: Mine Production data entry (trip tickets, booklets, monthly production) and the master data they depend on.
import { SCHEMA } from "./schema.js";
import * as DB from "./db.js";
import * as Sync from "./sync.js";
import * as Auth from "./auth.js";
import { h, card, btn, chip, toast, sheet, confirmBox } from "./ui.js";
import { listView } from "./list.js";
import { formSheet, show } from "./forms.js";
import { importSheet } from "./imp.js";
import { labelOf } from "./rules.js";
import { today, n0, cap, MONTHS } from "./util.js";
import { VERSION } from "./config.js";

const pref = (k, d) => localStorage.getItem("cpcdin_" + k) || d, setPref = (k, v) => localStorage.setItem("cpcdin_" + k, v);

export function home(root, go) {
  const t = today(), n = DB.live("trip_ticket").filter((r) => r.prod_date === t).length;
  root.append(card("Today", h("div", { class: "kv" }, h("div", {}, h("span", {}, "Trip tickets keyed today"), h("b", {}, String(n))), h("div", {}, h("span", {}, "Waiting to send"), h("b", {}, String(Sync.status.pending))))),
    h("div", { class: "tiles" }, btn("New trip ticket", () => { go("tickets"); setTimeout(() => document.querySelector("[data-new]")?.click(), 50); }, "primary big"),
      btn("Tickets", () => go("tickets"), "big"), btn("Monthly production", () => go("production"), "big"), btn("Master data", () => go("master"), "big")));
  const setup = ["equipment_unit", "mining_area", "stock_pile"].filter((x) => !DB.live(x).length);
  if (setup.length) root.append(card("Set up first", h("p", {}, "Trip tickets need these registers. Import or add them under Master data: "), h("p", {}, h("b", {}, setup.map((x) => SCHEMA[x].title).join(", ")))));
}

export function tickets(root) {
  const date = h("input", { type: "date", value: pref("date", today()), onchange: () => { setPref("date", date.value); redraw(); } });
  const shift = h("select", { onchange: () => { setPref("shift", shift.value); redraw(); } }, ["day", "night"].map((s) => h("option", { value: s, selected: s === pref("shift", "day") }, cap(s) + " shift")));
  const sum = h("div", { class: "sumline" }), box = h("div", {});
  const rows = () => DB.live("trip_ticket").filter((r) => r.prod_date === date.value && r.shift === shift.value);
  const gaps = (rs) => {   // missing numbers inside each booklet's run for the shift
    const by = {}; rs.forEach((r) => (by[r.booklet_id || "-"] ||= []).push(r.ticket_no));
    return Object.values(by).flatMap((ns) => { ns.sort((a, b) => a - b); const o = []; for (let i = ns[0]; i <= ns.at(-1); i++) if (!ns.includes(i)) o.push(i); return o; });
  };
  const last = () => DB.live("trip_ticket").sort((a, b) => b.ticket_no - a.ticket_no)[0];
  const defaults = () => ({ prod_date: date.value, shift: shift.value, ticket_no: (last()?.ticket_no || 0) + 1, material: pref("material", "ore"), block_id: pref("block", "") || null });
  const redraw = () => {
    const rs = rows(), live = rs.filter((r) => r.ticket_state !== "void"), g = gaps(rs);
    sum.replaceChildren(h("b", {}, `${live.length} ticket(s)`), ` · ${n0(live.reduce((s, r) => s + (+r.wmt || 0), 0))} WMT`, rs.length - live.length ? ` · ${rs.length - live.length} void` : "",
      g.length ? h("span", { class: "badtxt" }, ` · missing no. ${g.slice(0, 12).join(", ")}${g.length > 12 ? "…" : ""}`) : "");
    box.replaceChildren(listView("trip_ticket", { rows, sort: (a, b) => a.ticket_no - b.ticket_no, defaults, next: true, imp: { skip: [], rows: [], note: "Ticket numbers must be unique. Truck and loader are matched by unit number." },
      form: { keep: ["prod_date", "shift", "material", "block_id", "dest_pile_id", "dest_dump_id", "loader_id"], afterNext: (cs) => { cs.ticket_no.set((last()?.ticket_no || 0) + 1); setPref("material", cs.material.get() || "ore"); setPref("block", cs.block_id.get() || ""); } },
      onDraw: () => {} }));
  };
  root.append(card("Trip tickets", h("div", { class: "bar" }, date, shift, btn("Booklets", () => bookletSheet())), sum, box)); redraw();
  DB.subscribe((t) => { if (root.isConnected && t === "trip_ticket") redraw(); });
}
function bookletSheet() { const c = sheet("Ticket booklets", listView("ticket_booklet", { imp: { note: "One row per booklet: first and last ticket number." } }), [{ label: "Close", onclick: (cl) => cl() }]); }

export function production(root) {
  root.append(card("Monthly production", h("p", { class: "muted" }, "One row per month and mining area (or tenement). Leave both blank for a site total. Ore total is added up from the four classes unless you type it."),
    listView("mpd_production", { sort: (a, b) => b.period.localeCompare(a.period), canDelete: true,
      imp: { rows: Array.from({ length: 12 }, (_, i) => ({ period: `2026-${String(i + 1).padStart(2, "0")}` })), note: "Month must be YYYY-MM. Give a mining area or a tenement, or leave both blank for a site total." } })));
}

const DEPTS = [["Master data", "Core"], ["Shared", "Shared"], ["SMD", "SMD"], ["MPD", "MPD"], ["EMD", "EMD"], ["SCM", "SCM"], ["HRA", "HRA"], ["ENV and MPE", "ENV / MPE"]];
const OFF = new Set(["shift_lineup", "shift_log", "shift_lock"]);   // set aside for now
// A deleted table is only taken out of Master data (a marker row in field_def); the server table itself stays, so it can be restored.
const removedDef = (t) => DB.live("field_def").find((d) => d.tbl === t && d.key === "__removed");
const isRemoved = (t) => !!removedDef(t);
const inGroup = (g) => Object.keys(SCHEMA).filter((n) => SCHEMA[n].group === g && !OFF.has(n) && !isRemoved(n));
const isAdmin = () => Auth.role() === "admin";
export function master(root) {
  let g = pref("mgroup", "Master data"); if (!inGroup(g).length) g = "Master data";
  const names = inGroup(g); let t = pref("master", names[0]); if (!names.includes(t)) t = names[0];
  const redraw = () => { root.replaceChildren(); master(root); };
  const gtabs = h("div", { class: "tabs" }, DEPTS.map(([k, l]) => h("button", { class: k === g ? "on" : "", onclick: () => { setPref("mgroup", k); setPref("master", inGroup(k)[0]); redraw(); } }, l)));
  const ttabs = h("div", { class: "tabs sub" }, names.map((m) => h("button", { class: m === t ? "on" : "", onclick: () => { setPref("master", m); redraw(); } }, SCHEMA[m].title)));
  const imp = !t ? null : { equipment_unit: "Equipment Model links a truck to its WMT and BCM per trip (Truck factors).", truck_factor: "One row per truck model and material. The model must match the Equipment model." }[t];
  const admin = !isAdmin() ? null : h("div", { class: "row", style: "gap:8px;margin:6px 0;flex-wrap:wrap" },
    !t ? null : btn("Delete this table", async () => {
      const n = DB.live(t).length;
      if (!(await confirmBox(`Delete the table "${SCHEMA[t].title}"${n ? ` and its ${n} row${n > 1 ? "s" : ""}` : ""}? It disappears from Master data. Anything that uses it will show blanks. You can bring the table back later, but not its rows.`, "Delete table"))) return;
      for (const r of DB.live(t)) await DB.softDelete(t, r);
      await DB.save("field_def", { tbl: t, key: "__removed", label: "__removed", hidden: true }, removedDef(t) || null);
      setPref("master", ""); toast("Table deleted"); redraw();
    }, "danger"),
    (() => { const gone = Object.keys(SCHEMA).filter((n) => SCHEMA[n].group === g && isRemoved(n));
      return gone.length ? h("span", { class: "row", style: "gap:6px;align-items:center" }, h("span", { class: "muted" }, "Deleted tables:"), gone.map((n) => btn(`Restore ${SCHEMA[n].title}`, async () => { await DB.softDelete("field_def", removedDef(n)); toast("Table restored"); redraw(); }))) : null; })());
  root.append(card("Master data", gtabs, ttabs, admin, names.length ? listView(t, { imp: { note: imp } }) : h("p", { class: "muted" }, "No tables in this department.")));
}

export function more(root, go, signOut) {
  const st = Sync.status, box = h("div", {});
  const draw = async () => {
    const o = await Sync.counts(), failed = o.filter((x) => x.failed);
    box.replaceChildren(h("div", { class: "kv" }, h("div", {}, h("span", {}, "Signed in as"), h("b", {}, Auth.session()?.user?.email || "–")), h("div", {}, h("span", {}, "Role"), h("b", {}, cap(Auth.role() || "–"))),
      h("div", {}, h("span", {}, "Waiting to send"), h("b", {}, String(st.pending))), h("div", {}, h("span", {}, "Last sync"), h("b", {}, st.last ? st.last.toLocaleTimeString() : "–")), h("div", {}, h("span", {}, "Version"), h("b", {}, VERSION))),
      st.error ? h("p", { class: "badtxt" }, st.error) : null,
      failed.length ? h("div", { class: "errs" }, h("b", {}, `${failed.length} entr${failed.length > 1 ? "ies" : "y"} the server refused:`), failed.slice(0, 10).map((x) => h("div", {}, `${SCHEMA[x.table].title}: ${labelOf(x.table, DB.get(x.table, x.id)) || x.id} — ${x.err}`)), btn("Try again", async () => { await Sync.retryFailed(); draw(); })) : null,
      h("div", { class: "bar" }, btn("Sync now", async () => { await Sync.run(); draw(); }), btn("Check for update", async () => { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); toast("Checked. A new version loads by itself."); }), btn("Sign out", signOut, "danger")));
  };
  root.append(card("Account and sync", box)); draw();
}
