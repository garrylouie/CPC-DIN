// A searchable list for any table, with add, edit, delete and Excel import.
import { SCHEMA } from "./schema.js";
import { S as SC } from "./fields.js";
import { fieldsSheet } from "./fieldsui.js";
import * as DB from "./db.js";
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
  if (u.length) return toast(`In use (${u.join(", ")}). Set it to inactive instead.`, true);
  if (await confirmBox(`Delete ${labelOf(t, row) || "this row"}? It disappears from the lists but stays in the audit trail.`, "Delete")) { await DB.softDelete(t, row); toast("Deleted"); after?.(); }
}
/** opts: { rows(): list, cols, defaults, form: {hide,...}, imp: {rows,note}, extra: [buttons], canDelete } */
export function listView(t, opts = {}) {
  const S = SCHEMA[t], root = h("div", { class: "list" });
  const colsNow = () => { const s = SC(t); return (opts.cols ? [...opts.cols.filter((c) => s.fields.some((f) => f.n === c)), ...s.fields.filter((f) => f.custom).slice(0, 2).map((f) => f.n)] : s.cols).map((c) => s.fields.find((f) => f.n === c)).filter(Boolean); };
  let fields = colsNow();
  const q = h("input", { type: "search", placeholder: "Search…", class: "search" });
  const body = h("div", { class: "tbl" });
  const draw = () => {
    fields = colsNow();
    const term = q.value.trim().toLowerCase();
    const rows = (opts.rows ? opts.rows() : DB.live(t)).filter((r) => !term || fields.some((f) => show(t, f, r).toLowerCase().includes(term)));
    const sorted = opts.sort ? rows.sort(opts.sort) : rows.sort((a, b) => labelOf(t, a).localeCompare(labelOf(t, b), undefined, { numeric: true }));
    body.replaceChildren(sorted.length ? h("table", {}, h("thead", {}, h("tr", {}, fields.map((f) => h("th", {}, f.l)), h("th", {}, ""))),
      h("tbody", {}, sorted.slice(0, 300).map((r) => h("tr", { class: r.active === false || r.ticket_state === "void" ? "dim" : "", onclick: () => formSheet(t, r, { ...(opts.form || {}), onSaved: draw }) },
        fields.map((f) => h("td", { class: f.t === "num" || f.t === "int" ? "r" : "" }, show(t, f, r))),
        h("td", {}, opts.canDelete === false ? "" : h("button", { class: "x", type: "button", title: "Delete", onclick: (e) => { e.stopPropagation(); remove(t, r, draw); } }, "×")))))) : h("div", { class: "empty" }, term ? "No match." : `No ${S.title.toLowerCase()} yet.`),
      sorted.length > 300 ? h("p", { class: "muted" }, `Showing 300 of ${sorted.length}. Use search.`) : null);
    opts.onDraw?.(sorted);
  };
  q.addEventListener("input", draw);
  const unsub = DB.subscribe((x) => { if (!root.isConnected) return unsub(); if (x === t) draw(); });
  const nb = btn("+ New", () => formSheet(t, null, { ...(opts.form || {}), defaults: opts.defaults?.(), onSaved: draw, next: opts.next }), "primary"); nb.setAttribute("data-new", "");
  root.append(h("div", { class: "bar" }, q, nb,
    btn("Fields", () => fieldsSheet(t, draw)), opts.imp === false ? null : btn("Excel", () => importSheet(t, { ...(opts.imp || {}), after: draw })), ...(opts.extra || [])), body);
  draw(); return root;
}
