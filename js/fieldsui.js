// "Fields" editor for any table: add, rename, reorder, hide/show, choose list columns, change type, delete.
import { SCHEMA } from "./schema.js";
import * as DB from "./db.js";
import { h, btn, toast, sheet, confirmBox } from "./ui.js";
import { S } from "./fields.js";
import { S as SC } from "./fields.js";
import * as Auth from "./auth.js";

const TYPES = [["text", "Text"], ["num", "Number (decimals)"], ["int", "Whole number"], ["date", "Date"], ["bool", "Yes / No"], ["sel", "Choice list"]];
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
/** save a new field order (and the list columns) for table t */
export async function saveLayout(t, order, cols) {
  const defs = DB.live("field_def").filter((d) => d.tbl === t);
  for (const [key, list] of [["__order", order], ["__cols", cols]]) {
    if (!list) continue;
    const d = defs.find((x) => x.key === key), p = { label: key, hidden: false, opts: list.join(",") };
    await DB.save("field_def", d ? p : { tbl: t, key, ...p }, d || null);
  }
}
export function fieldsSheet(t, onChange) {
  const body = h("div", {}), defs = () => DB.live("field_def").filter((d) => d.tbl === t);
  const done = () => { onChange?.(); draw(); };
  const patch = async (key, p) => { const d = defs().find((x) => x.key === key); await DB.save("field_def", d ? p : { tbl: t, key, ...p }, d || null); done(); };
  const setMeta = (key, list) => patch(key, { label: key, hidden: false, opts: list.join(",") });
  const move = async (n, dir) => {
    const ns = S(t).fields.map((f) => f.n), i = ns.indexOf(n), j = i + dir; if (j < 0 || j >= ns.length) return;
    [ns[i], ns[j]] = [ns[j], ns[i]]; await setMeta("__order", ns);
  };
  const toggleCol = async (n) => { const s = S(t), cur = s.cols.includes(n) ? s.cols.filter((c) => c !== n) : [...s.cols, n]; if (!cur.length) return toast("Keep at least one list column", true); const all = s.fields.map((f) => f.n); await saveLayout(t, all, all.filter((x) => cur.includes(x))); done(); };
  const rename = (f) => { const inp = h("input", { type: "text", class: "search", value: f.l });
    sheet("Rename field", h("div", { class: "form" }, inp), [{ label: "Cancel", onclick: (c) => c() }, { label: "Save", cls: "primary", onclick: async (c) => { const v = inp.value.trim(); if (!v) return toast("Type a name", true); c(); await (f.custom ? DB.save("field_def", { label: v }, DB.get("field_def", f.defId)).then(done) : patch(f.n, { label: v, hidden: false })); } }]); };
  const retype = (f) => { const ty = h("select", {}, TYPES.map(([v, l]) => h("option", { value: v, selected: v === f.t }, l))), op = h("input", { type: "text", class: "search", value: (f.opts || []).join(", "), placeholder: "Choices, separated by commas" });
    sheet("Change field type", h("div", { class: "form" }, h("p", { class: "muted" }, "Values already entered are kept as they are."), ty, op), [{ label: "Cancel", onclick: (c) => c() }, { label: "Save", cls: "primary", onclick: async (c) => { const o = op.value.split(",").map((x) => x.trim()).filter(Boolean); if (ty.value === "sel" && o.length < 2) return toast("Give at least two choices", true); c(); await DB.save("field_def", { type: ty.value, opts: ty.value === "sel" ? o.join(", ") : null }, DB.get("field_def", f.defId)); done(); } }]); };
  const admin = () => Auth.role() === "admin";
  const linkTables = () => Object.keys(SCHEMA).filter((n) => n !== "field_def" && !(/^user_table_/.test(n) && !SC(n).claimed));
  const linkFields = (tt) => SC(tt).fields.filter((f) => !["ref", "bool", "ts"].includes(f.t));
  const setLink = (f) => {
    const [ct, cf] = String(f.link || "").split("."), tsel = h("select", {}, linkTables().map((n) => h("option", { value: n, selected: n === ct }, SC(n).title)));
    const fsel = h("select", {}), fill = () => fsel.replaceChildren(...linkFields(tsel.value).map((x) => h("option", { value: x.n, selected: x.n === cf }, x.l)));
    tsel.addEventListener("change", fill); fill();
    const put = async (opts, c) => { c(); if (f.custom) await DB.save("field_def", { opts }, DB.get("field_def", f.defId)); else await DB.save("field_def", { opts, hidden: false }, defs().find((d) => d.key === f.n) || null).catch(() => {}); done(); };
    const save = async (c) => { if (!fsel.value) return toast("Choose a field", true); if (tsel.value === t && fsel.value === f.n) return toast("A field cannot list its own values", true); const opts = `@${tsel.value}.${fsel.value}`;
      if (f.custom) return put(opts, c); c(); await patch(f.n, { opts, hidden: false }); };
    sheet(`Drop-down list · ${f.l}`, h("div", { class: "form" }, h("p", { class: "muted" }, "The choices in this field come from the values of a field in another table. They update as that table changes."),
      h("label", { class: "fld" }, h("span", {}, "Table"), tsel), h("label", { class: "fld" }, h("span", {}, "Field"), fsel)),
      [{ label: "Cancel", onclick: (c) => c() }, f.link ? { label: "Remove link", onclick: async (c) => { c(); if (f.custom) await DB.save("field_def", { opts: null }, DB.get("field_def", f.defId)); else await patch(f.n, { opts: null, hidden: false }); done(); } } : null, { label: "Save", cls: "primary", onclick: save }].filter(Boolean));
  };
  const flagsOf = (f) => String((defs().find((d) => d.key === (f.custom ? f.n.slice(2) : f.n)) || {}).flags || "").split(/[ ,]+/).filter(Boolean);
  const setFlag = (f, tok) => { const k = f.custom ? f.n.slice(2) : f.n, cur = flagsOf(f), has = cur.includes(tok);
    let next = cur.filter((x) => x !== tok); if (!has) next.push(tok); if (tok === "req" || tok === "opt") next = next.filter((x) => x !== (tok === "req" ? "opt" : "req"));
    return patch(k, f.custom ? { flags: next.join(" ") } : { flags: next.join(" "), hidden: false }); };
  const draw = () => {
    const s = S(t), hid = defs().filter((d) => d.hidden && !d.type && !d.key.startsWith("__"));
    const nm = h("input", { type: "text", placeholder: "Field name, e.g. Operator licence", class: "search" }), ty = h("select", {}, TYPES.map(([v, l]) => h("option", { value: v }, l)));
    const op = h("input", { type: "text", placeholder: "Choices, separated by commas", class: "search", style: "display:none" });
    ty.addEventListener("change", () => { op.style.display = ty.value === "sel" ? "" : "none"; });
    const add = async () => {
      const label = nm.value.trim(), key = slug(label); if (!label || !key) return toast("Type a field name", true);
      if (SCHEMA[t].fields.some((f) => f.n === key || f.l.toLowerCase() === label.toLowerCase()) || defs().some((d) => d.key === key)) return toast("A field with that name already exists", true);
      const opts = op.value.split(",").map((x) => x.trim()).filter(Boolean);
      if (ty.value === "sel" && opts.length < 2) return toast("Give at least two choices, separated by commas", true);
      await DB.save("field_def", { tbl: t, key, label, type: ty.value, opts: ty.value === "sel" ? opts.join(", ") : null, hidden: false });
      toast("Field added"); done();
    };
    const tl = (f) => (TYPES.find((x) => x[0] === f.t)?.[1] || (f.t === "ref" ? "Link" : f.t === "ts" ? "Date and time" : f.t));
    const row = (f, i) => h("div", { class: "frow" },
      h("span", {}, f.l, f.req ? h("b", { class: "req" }, " *") : "", h("small", { class: "muted" }, "  " + tl(f) + (f.link ? " → " + (SC(f.link.split(".")[0]).title) + " / " + (SC(f.link.split(".")[0]).fields.find((x) => x.n === f.link.split(".")[1])?.l || f.link.split(".")[1]) : ""))),
      h("span", { class: "facts" },
        btn("↑", () => move(f.n, -1)), btn("↓", () => move(f.n, 1)),
        btn(s.cols.includes(f.n) ? "In list ✓" : "In list", () => toggleCol(f.n)),
        btn("Rename", () => rename(f)),
        f.custom ? btn("Type", () => retype(f)) : "",
        admin() && f.t === "text" ? btn(f.link ? "Linked ✓" : "Link list", () => setLink(f)) : "",
        admin() ? btn(f.req ? "Required ✓" : "Required", () => setFlag(f, f.req ? "opt" : "req")) : "",
        admin() ? btn(f.lock ? "Locked ✓" : "Lock", () => setFlag(f, "lock")) : "",
        f.custom ? btn("Delete", async () => { if (await confirmBox(`Delete the field "${f.l}"? Values already entered are kept but no longer shown.`, "Delete")) { await DB.softDelete("field_def", DB.get("field_def", f.defId)); done(); } }, "danger")
          : (f.req && !admin()) ? h("small", { class: "muted" }, "required") : btn(admin() ? "Delete" : "Hide", async () => { if (f.req && !(await confirmBox(`"${f.l}" is required. Delete it anyway? Rows can then be saved without it. You can restore it under Deleted fields.`, "Delete"))) return; patch(f.n, { hidden: true }); }, admin() ? "danger" : "")));
    body.replaceChildren(h("div", { class: "fields" }, s.fields.map(row)),
      hid.length ? h("div", {}, h("h4", {}, admin() ? "Deleted fields" : "Hidden"), hid.map((d) => h("div", { class: "frow" }, h("span", {}, SCHEMA[t].fields.find((f) => f.n === d.key)?.l || d.key), btn(admin() ? "Restore" : "Show", () => patch(d.key, { hidden: false }))))) : null,
      h("h4", {}, "Add a field"), h("div", { class: "form" }, nm, ty, op, btn("Add field", add, "primary")));
  };
  draw();
  return sheet(`Fields · ${S(t).title}`, body, [{ label: "Done", cls: "primary", onclick: (c) => c() }]);
}
