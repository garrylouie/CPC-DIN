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
  const toks = (d) => String(d?.flags || "").split(/[ ,]+/).filter(Boolean), ftoks = Object.fromEntries(defs.map((d) => [d.key, toks(d)]));
  const fopts = Object.fromEntries(defs.map((d) => [d.key, d.opts]));
  const flag = (f) => { const key = f.custom ? f.n.slice(XP.length) : f.n, k = ftoks[key] || [], o = {}; if (f.t === "text" && /^@[a-z0-9_]+\.[a-z0-9_]+$/.test(String(fopts[key] || ""))) o.link = String(fopts[key]).slice(1); if (k.includes("req")) o.req = true; else if (k.includes("opt")) o.req = false; if (k.includes("lock")) o.lock = true; return o; };
  let fields = [...base.fields.filter((f) => !hidden.has(f.n)).map((f) => ({ ...f, ...(rename[f.n] ? { l: rename[f.n] } : {}), ...flag(f) })), ...custom.map((f) => ({ ...f, ...flag(f) }))];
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

/** the values another table's field currently holds: the drop-down list of a linked field (plus the value already saved, if it has since gone) */
export function linkValues(link, current) {
  const [tt, fn] = String(link).split("."), seen = new Set();
  for (const r of DB.live(tt)) { const v = r[fn]; if (v != null && v !== "" && r.active !== false && typeof v !== "object") seen.add(String(v)); }
  if (current != null && current !== "") seen.add(String(current));
  return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
