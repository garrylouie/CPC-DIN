// A searchable list for any table, with add, edit, delete and Excel import.
import { SCHEMA } from "./schema.js";
import { S as SC } from "./fields.js";
import { fieldsSheet, saveLayout } from "./fieldsui.js";
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import { canWriteTable } from "./access.js";
import { h, btn, toast, confirmBox } from "./ui.js";
import { formSheet, show } from "./forms.js";
import { importSheet } from "./imp.js";
import { labelOf } from "./rules.js";

/** who still points at this row? */
export function usedBy(t, id) {
  const hits = [];
  for (const [ot, S] of Object.entries(SCHEMA)) for (const f of S.fields) if (f.t === "ref" && f.ref === t) {
    const n = DB.live(ot).filter((r) => r[f.n] === id).length; if (n) hits.push(`${n} in ${S.title.toLowerCase()}`);
  }
  return hits;
}
export async function remove(t, row, after) {
  const u = usedBy(t, row.id);
  const warn = u.length ? ` It is still used by ${u.join(", ")}; those records will show it blank.` : "";
  if (await confirmBox(`Delete ${labelOf(t, row) || "this row"}?${warn} It disappears from the lists but stays in the audit trail.`, "Delete")) { await DB.softDelete(t, row); toast("Deleted"); after?.(); }
}
export async function removeMany(t, rows, after) {
  if (!rows.length) return;
  const used = rows.filter((r) => usedBy(t, r.id).length).length;
  const warn = used ? ` ${used} of them are still used by other records, which will show them blank.` : "";
  if (!(await confirmBox(`Delete ${rows.length} row${rows.length > 1 ? "s" : ""}?${warn} They disappear from the lists but stay in the audit trail.`, "Delete"))) return;
  for (const r of rows) await DB.softDelete(t, r);
  toast(`Deleted ${rows.length}`); after?.();
}
/** opts: { rows(): list, cols, defaults, form: {hide,...}, imp: {rows,note}, extra: [buttons], canDelete } */
export function listView(t, opts = {}) {
  const S = SC(t), root = h("div", { class: "list" }), sel = new Set();
  const colsNow = () => { const s = SC(t); return (opts.cols && !s.colsSet && !s.ordered ? [...opts.cols.filter((c) => s.fields.some((f) => f.n === c)), ...s.fields.filter((f) => f.custom).map((f) => f.n)] : s.cols).map((c) => s.fields.find((f) => f.n === c)).filter(Boolean); };
  let fields = colsNow();
  const q = h("input", { type: "search", placeholder: "Search…", class: "search" });
  const pk = "cpcdin_sort_" + t, getSort = () => { try { return JSON.parse(localStorage.getItem(pk)) || null; } catch { return null; } };
  let arrange = false, dragN = null;
  const moveCol = async (n, to) => {           // to: target column name, or +1 / -1
    const s = SC(t), vis = fields.map((f) => f.n), i = vis.indexOf(n);
    let j = typeof to === "number" ? i + to : vis.indexOf(to); if (i < 0 || j < 0 || j >= vis.length || i === j) return;
    vis.splice(j, 0, vis.splice(i, 1)[0]);
    const rest = s.fields.map((f) => f.n).filter((x) => !vis.includes(x));
    await saveLayout(t, [...vis, ...rest], vis); draw();
  };
  const sortBy = (n) => { const c = getSort(); localStorage.setItem(pk, JSON.stringify({ n, dir: c?.n === n ? -c.dir : 1 })); draw(); };
  const val = (f, r) => { const v = r[f.n]; return f.t === "num" || f.t === "int" ? (v == null || v === "" ? -Infinity : +v) : show(t, f, r).toLowerCase(); };
  const th = (f) => { const c = getSort(), mark = c?.n === f.n ? (c.dir > 0 ? " ▲" : " ▼") : "";
    return h("th", { draggable: "true", title: "Click to sort. Drag to move the column.", class: "sortable",
      onclick: () => !arrange && sortBy(f.n),
      ondragstart: (e) => { dragN = f.n; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", f.n); },
      ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add("over"); },
      ondragleave: (e) => e.currentTarget.classList.remove("over"),
      ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const n = dragN || e.dataTransfer.getData("text/plain"); dragN = null; if (n) moveCol(n, f.n); } },
      arrange ? h("button", { class: "mv", type: "button", title: "Move left", onclick: (e) => { e.stopPropagation(); moveCol(f.n, -1); } }, "‹") : null,
      f.l + mark,
      arrange ? h("button", { class: "mv", type: "button", title: "Move right", onclick: (e) => { e.stopPropagation(); moveCol(f.n, 1); } }, "›") : null); };
  // ---- manual row order (shared, kept in one field_def row per table) and its lock
  const rowDef = () => DB.live("field_def").find((d) => d.tbl === t && d.key === "__rows");
  const rowOrder = () => String(rowDef()?.opts || "").split(",").filter(Boolean), rowLocked = () => /\block\b/.test(rowDef()?.flags || "");
  const manualOk = !opts.rows && !opts.sort && opts.manual !== false;
  let rowMode = false, dragId = null;
  const saveRows = async (ids, lock = rowLocked()) => { const d = rowDef(), p = { label: "__rows", hidden: false, opts: ids.join(","), flags: lock ? "lock" : "" }; await DB.save("field_def", d ? p : { tbl: t, key: "__rows", ...p }, d || null); };
  const moveRow = async (id, to) => {           // to: target row id, or +1 / -1
    const ids = DB.live(t).sort(byOrder).map((r) => r.id), i = ids.indexOf(id), j = typeof to === "number" ? i + to : ids.indexOf(to);
    if (i < 0 || j < 0 || j >= ids.length || i === j) return; ids.splice(j, 0, ids.splice(i, 1)[0]); await saveRows(ids); draw();
  };
  const byOrder = (a, b) => { const o = rowOrder(), x = o.indexOf(a.id), y = o.indexOf(b.id); return (x < 0 ? 1e6 : x) - (y < 0 ? 1e6 : y) || labelOf(t, a).localeCompare(labelOf(t, b), undefined, { numeric: true }); };
  const arrBtn = btn("Arrange rows", () => { if (rowLocked()) return toast("The row order is locked. An admin can unlock it.", true); rowMode = !rowMode; if (rowMode) { localStorage.removeItem(pk); q.value = ""; } draw(); });
  const lockBtn = btn("Lock rows", async () => { const lk = rowLocked(); if (lk && Auth.role() !== "admin") return toast("Only an admin can unlock the row order", true); rowMode = false; await saveRows(rowOrder().length ? rowOrder() : DB.live(t).sort(byOrder).map((r) => r.id), !lk); toast(lk ? "Row order unlocked" : "Row order locked"); draw(); });
  const body = h("div", { class: "tbl" }), delSel = btn("Delete selected", () => removeMany(t, DB.live(t).filter((r) => sel.has(r.id)), () => { sel.clear(); draw(); }), "danger");
  const cfs = {};   // column header filters
  const draw = () => {
    fields = colsNow();
    const term = q.value.trim().toLowerCase();
    const cfOn = (f) => cfs[f.n] ? true : false, cfHit = (f, r) => (f.t === "ts" || f.t === "date" ? String(r[f.n] || "").slice(0, 10) === cfs[f.n] : show(t, f, r).toLowerCase().includes(String(cfs[f.n]).toLowerCase()));
    const rows = (opts.rows ? opts.rows() : DB.live(t)).filter((r) => (!term || fields.some((f) => show(t, f, r).toLowerCase().includes(term))) && fields.every((f) => !cfOn(f) || cfHit(f, r)));
    const c = getSort(), cf = c && fields.find((f) => f.n === c.n);
    const custom = manualOk && !cf && (rowMode || rowOrder().length);
    const sorted = custom ? rows.sort(byOrder) : cf ? rows.sort((a, b) => { const x = val(cf, a), y = val(cf, b); return (x < y ? -1 : x > y ? 1 : 0) * c.dir; }) : opts.sort ? rows.sort(opts.sort) : rows.sort((a, b) => labelOf(t, a).localeCompare(labelOf(t, b), undefined, { numeric: true }));
    const shown = sorted.slice(0, 2000), canDel = opts.canDelete !== false && canWriteTable(t);
    for (const id of [...sel]) if (!DB.live(t).some((r) => r.id === id)) sel.delete(id);
    delSel.style.display = sel.size && canDel ? "" : "none"; delSel.textContent = `Delete selected (${sel.size})`;
    const all = h("input", { type: "checkbox", title: "Select all shown", checked: shown.length > 0 && shown.every((r) => sel.has(r.id)), onclick: (e) => { e.stopPropagation(); shown.forEach((r) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id))); draw(); } });
    const lk = rowLocked(); if (lk) rowMode = false;
    arrBtn.style.display = lockBtn.style.display = manualOk ? "" : "none"; arrBtn.classList.toggle("on", rowMode); arrBtn.textContent = rowMode ? "Done arranging rows" : "Arrange rows";
    lockBtn.textContent = lk ? "🔒 Unlock rows" : "Lock rows"; lockBtn.classList.toggle("on", lk);
    const drag = rowMode && !term;
    const sx = body.scrollLeft, sy = body.scrollTop;   // a redraw (sync, edit) must not throw the reader back to the top-left
    body.replaceChildren(sorted.length || (opts.colFilter && Object.values(cfs).some(Boolean)) ? h("table", {}, h("thead", {}, h("tr", {}, drag ? h("th", {}, "") : null, canDel ? h("th", {}, all) : null, fields.map(th), (opts.virtual || []).map((v) => h("th", { class: "r" }, v.l)), h("th", {}, "")), opts.colFilter ? h("tr", { class: "cfrow" }, drag ? h("th", {}, "") : null, canDel ? h("th", {}, "") : null, fields.map((f) => h("th", {}, h("input", { class: "cf", type: f.t === "ts" || f.t === "date" ? "date" : "text", placeholder: "Filter", value: cfs[f.n] || "", "data-f": f.n, title: "Filter this column",
        oninput: (e) => { cfs[f.n] = e.target.value; const pos = e.target.selectionStart; draw(); const el = body.querySelector(`input.cf[data-f="${f.n}"]`); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} } } }))), (opts.virtual || []).map(() => h("th", {}, "")), h("th", {}, Object.values(cfs).some(Boolean) ? h("button", { class: "ed", type: "button", onclick: () => { for (const k in cfs) delete cfs[k]; draw(); } }, "Clear") : "")) : null),
      h("tbody", {}, shown.map((r) => h("tr", { class: (r.active === false || r.ticket_state === "void" ? "dim" : "") + (drag ? " dragrow" : ""), draggable: drag ? "true" : null, onclick: () => formSheet(t, r, { ...(opts.form || {}), onSaved: draw }),
        ondragstart: drag ? (e) => { dragId = r.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.id); } : null,
        ondragover: drag ? (e) => { e.preventDefault(); e.currentTarget.classList.add("over"); } : null, ondragleave: drag ? (e) => e.currentTarget.classList.remove("over") : null,
        ondrop: drag ? (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const id = dragId || e.dataTransfer.getData("text/plain"); dragId = null; if (id && id !== r.id) moveRow(id, r.id); } : null },
        drag ? h("td", { class: "grip", onclick: (e) => e.stopPropagation() }, h("span", { title: "Drag to move" }, "⠿"), h("button", { class: "mv", type: "button", title: "Move up", onclick: (e) => { e.stopPropagation(); moveRow(r.id, -1); } }, "↑"), h("button", { class: "mv", type: "button", title: "Move down", onclick: (e) => { e.stopPropagation(); moveRow(r.id, 1); } }, "↓")) : null,
        canDel ? h("td", { onclick: (e) => e.stopPropagation() }, h("input", { type: "checkbox", checked: sel.has(r.id), onclick: (e) => { e.stopPropagation(); e.target.checked ? sel.add(r.id) : sel.delete(r.id); draw(); } })) : null,
        fields.map((f) => h("td", { class: f.t === "num" || f.t === "int" ? "r" : "" }, show(t, f, r))),
        (opts.virtual || []).map((v) => h("td", { class: "r" }, v.get(r))),
        h("td", { class: "acts" }, h("button", { class: "ed", type: "button", title: "Edit", onclick: (e) => { e.stopPropagation(); formSheet(t, r, { ...(opts.form || {}), onSaved: draw }); } }, "Edit"), !canDel ? "" : h("button", { class: "x", type: "button", title: "Delete", onclick: (e) => { e.stopPropagation(); remove(t, r, draw); } }, "×")))))) : h("div", { class: "empty" }, term ? "No match." : `No ${S.title.toLowerCase()} yet.`),
      sorted.length > 2000 ? h("p", { class: "muted" }, `Showing 2000 of ${sorted.length}. Use search.`) : "");
    opts.onDraw?.(sorted); fit(); body.scrollLeft = sx; body.scrollTop = sy;
  };
  const fit = () => { if (!body.isConnected) return; const top = body.getBoundingClientRect().top; body.style.maxHeight = Math.max(220, window.innerHeight - Math.max(top, 0) - 14) + "px"; };   // the table scrolls inside; the tabs, buttons and header row stay put
  const onResize = () => (root.isConnected ? fit() : window.removeEventListener("resize", onResize)); window.addEventListener("resize", onResize);
  q.addEventListener("input", draw);
  const unsub = DB.subscribe((x) => { if (!root.isConnected) return unsub(); if (x === t) draw(); });
  const nb = btn("+ New", () => formSheet(t, null, { ...(opts.form || {}), defaults: opts.defaults?.(), onSaved: draw, next: opts.next }), "primary"); nb.setAttribute("data-new", "");
  if (!canWriteTable(t)) { root.classList.add("ro"); root.append(h("div", { class: "bar" }, q, h("span", { class: "chip" }, "View Only"), ...(opts.extra || [])), body); draw(); requestAnimationFrame(fit); setTimeout(fit, 300); return root; }
  root.append(h("div", { class: "bar" }, q, nb,
    delSel, arrBtn, lockBtn, (() => { const b = btn("Arrange columns", () => { arrange = !arrange; b.classList.toggle("on", arrange); b.textContent = arrange ? "Done arranging" : "Arrange columns"; draw(); }); return b; })(), btn("Fields", () => fieldsSheet(t, draw)), opts.imp === false ? null : btn("Excel", () => importSheet(t, { ...(opts.imp || {}), after: draw })), ...(opts.extra || [])), body);
  draw(); requestAnimationFrame(fit); setTimeout(fit, 300); return root;
}
