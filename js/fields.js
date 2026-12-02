// The schema as it is right now: built-in fields (some may be hidden) plus the fields added inside the app (field_def).
// Values of added fields live on the row as x_<key> and travel to the server in the "extra" column, so adding a field never needs a server change.
import { SCHEMA } from "./schema.js";
import * as DB from "./db.js";
export const XP = "x_";
let memo = new Map();
DB.subscribe((t) => { if (t === "field_def") memo = new Map(); });
export function S(t) {
  const base = SCHEMA[t]; if (!base || t === "field_def") return base;
  if (memo.has(t)) return memo.get(t);
  const all = DB.live("field_def").filter((d) => d.tbl === t), meta = (k) => all.find((d) => d.key === k), defs = all.filter((d) => !d.key.startsWith("__"));
  const hidden = new Set(defs.filter((d) => d.hidden && !d.type).map((d) => d.key));
  const rename = Object.fromEntries(defs.filter((d) => !d.type && d.label).map((d) => [d.key, d.label]));
  const custom = defs.filter((d) => d.type && !d.hidden).sort((a, b) => String(a.created_at || a.edited_at).localeCompare(String(b.created_at || b.edited_at)))
    .map((d) => ({ n: XP + d.key, t: d.type, l: d.label || d.key, custom: true, defId: d.id, ...(d.type === "sel" ? { opts: String(d.opts || "").split(",").map((x) => x.trim()).filter(Boolean) } : {}) }));
  let fields = [...base.fields.filter((f) => f.req || !hidden.has(f.n)).map((f) => (rename[f.n] ? { ...f, l: rename[f.n] } : f)), ...custom];
  const ord = String(meta("__order")?.opts || "").split(",").filter(Boolean);
  if (ord.length) fields = [...fields].sort((a, b) => { const i = ord.indexOf(a.n), j = ord.indexOf(b.n); return (i < 0 ? 1e3 : i) - (j < 0 ? 1e3 : j); });
  const cs = String(meta("__cols")?.opts || "").split(",").filter(Boolean);
  // a field added after the layout was saved is not in either list yet: show it in the list
  const fresh = custom.filter((f) => !ord.includes(f.n) && !cs.includes(f.n)).map((f) => f.n);
  let cols = cs.length ? [...cs.filter((c) => fields.some((f) => f.n === c)), ...fresh] : [...base.cols.filter((c) => fields.some((f) => f.n === c)), ...custom.map((f) => f.n)];
  const pos = (n) => fields.findIndex((f) => f.n === n);
  if (ord.length) cols.sort((a, b) => pos(a) - pos(b));      // list columns follow the field order
  const tm = meta("__table");                       // admin-set name and department (also how a spare slot is claimed)
  const out = { ...base, ...(tm ? { title: tm.label || base.title, group: tm.opts || base.group, claimed: true } : {}), ordered: ord.length > 0, fields, cols, colsSet: cs.length > 0, hiddenKeys: hidden };
  memo.set(t, out); return out;
}
export const extraOf = (r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k.startsWith(XP) && v !== undefined));
export const unpack = (r) => { const { extra, ...rest } = r; return extra && typeof extra === "object" ? { ...rest, ...extra } : rest; };
