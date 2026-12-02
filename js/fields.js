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
  const defs = DB.live("field_def").filter((d) => d.tbl === t);
  const hidden = new Set(defs.filter((d) => d.hidden && !d.type).map((d) => d.key));
  const custom = defs.filter((d) => d.type && !d.hidden).sort((a, b) => String(a.created_at || a.edited_at).localeCompare(String(b.created_at || b.edited_at)))
    .map((d) => ({ n: XP + d.key, t: d.type, l: d.label || d.key, custom: true, defId: d.id, ...(d.type === "sel" ? { opts: String(d.opts || "").split(",").map((x) => x.trim()).filter(Boolean) } : {}) }));
  const fields = [...base.fields.filter((f) => f.req || !hidden.has(f.n)), ...custom];
  const out = { ...base, fields, cols: [...base.cols.filter((c) => fields.some((f) => f.n === c)), ...custom.slice(0, 2).map((f) => f.n)], hiddenKeys: hidden };
  memo.set(t, out); return out;
}
export const extraOf = (r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => k.startsWith(XP) && v !== undefined));
export const unpack = (r) => { const { extra, ...rest } = r; return extra && typeof extra === "object" ? { ...rest, ...extra } : rest; };
