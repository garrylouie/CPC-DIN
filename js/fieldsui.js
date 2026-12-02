// "Fields" editor for any table: add a field, hide or show a built-in one, delete an added one.
import { SCHEMA } from "./schema.js";
import * as DB from "./db.js";
import { h, btn, toast, sheet, confirmBox } from "./ui.js";
import { S } from "./fields.js";

const TYPES = [["text", "Text"], ["num", "Number (decimals)"], ["int", "Whole number"], ["date", "Date"], ["bool", "Yes / No"], ["sel", "Choice list"]];
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
export function fieldsSheet(t, onChange) {
  const body = h("div", {}), defs = () => DB.live("field_def").filter((d) => d.tbl === t);
  const draw = () => {
    const s = S(t), hid = defs().filter((d) => d.hidden && !d.type);
    const nm = h("input", { type: "text", placeholder: "Field name, e.g. Operator licence", class: "search" }), ty = h("select", {}, TYPES.map(([v, l]) => h("option", { value: v }, l)));
    const op = h("input", { type: "text", placeholder: "Choices, separated by commas", class: "search", style: "display:none" });
    ty.addEventListener("change", () => { op.style.display = ty.value === "sel" ? "" : "none"; });
    const add = async () => {
      const label = nm.value.trim(), key = slug(label); if (!label || !key) return toast("Type a field name", true);
      if (SCHEMA[t].fields.some((f) => f.n === key || f.l.toLowerCase() === label.toLowerCase()) || defs().some((d) => d.key === key)) return toast("A field with that name already exists", true);
      const opts = op.value.split(",").map((x) => x.trim()).filter(Boolean);
      if (ty.value === "sel" && opts.length < 2) return toast("Give at least two choices, separated by commas", true);
      await DB.save("field_def", { tbl: t, key, label, type: ty.value, opts: ty.value === "sel" ? opts.join(", ") : null, hidden: false });
      toast("Field added"); onChange?.(); draw();
    };
    const row = (f) => h("div", { class: "frow" }, h("span", {}, f.l, f.req ? h("b", { class: "req" }, " *") : "", h("small", { class: "muted" }, "  " + (TYPES.find((x) => x[0] === f.t)?.[1] || f.t === "ref" ? "Link" : f.t === "ts" ? "Date and time" : f.t))),
      f.custom ? btn("Delete", async () => { if (await confirmBox(`Delete the field "${f.l}"? Values already entered are kept but no longer shown.`, "Delete")) { await DB.softDelete("field_def", DB.get("field_def", f.defId)); onChange?.(); draw(); } }, "danger")
        : f.req ? h("small", { class: "muted" }, "required") : btn("Hide", async () => { await DB.save("field_def", { tbl: t, key: f.n, hidden: true }); onChange?.(); draw(); }));
    body.replaceChildren(h("div", { class: "fields" }, s.fields.map(row)),
      hid.length ? h("div", {}, h("h4", {}, "Hidden"), hid.map((d) => h("div", { class: "frow" }, h("span", {}, SCHEMA[t].fields.find((f) => f.n === d.key)?.l || d.key), btn("Show", async () => { await DB.softDelete("field_def", d); onChange?.(); draw(); })))) : null,
      h("h4", {}, "Add a field"), h("div", { class: "form" }, nm, ty, op, btn("Add field", add, "primary")));
  };
  draw();
  return sheet(`Fields · ${SCHEMA[t].title}`, body, [{ label: "Done", cls: "primary", onclick: (c) => c() }]);
}
