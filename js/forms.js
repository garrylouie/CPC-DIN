// Entry forms generated from the schema: one form for every table, with the same checks as import.
import { S as SC, linkValues } from "./fields.js";
import * as DB from "./db.js";
import { h, sheet, toast, btn } from "./ui.js";
import { cap, isNum } from "./util.js";
import { derive, check, labelOf, depFilter, AUTO } from "./rules.js";
import * as Auth from "./auth.js";
import { canWriteTable } from "./access.js";

export function refRows(f, current) {
  const w = f.where || {};
  return DB.live(f.ref).filter((r) => (r.active !== false || r.id === current) && (!f.filter || r.id === current || f.filter(r)) && Object.entries(w).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)))
    .sort((a, b) => labelOf(f.ref, a).localeCompare(labelOf(f.ref, b), undefined, { numeric: true }));
}
export const show = (t, f, row) => {            // a value as the person reads it
  const v = row[f.n]; if (v == null || v === "") return "";
  if (f.t === "ref") return labelOf(f.ref, DB.get(f.ref, v)) || "?";
  if (f.t === "bool") return v ? "Yes" : "No";
  if (f.t === "sel") return cap(v);
  if (f.t === "num") return Number.isInteger(+v) ? (+v).toLocaleString("en-US") : (+v).toLocaleString("en-US", { maximumFractionDigits: 3 });
  if (f.t === "ts") return String(v).replace("T", " ").slice(0, 16);
  return String(v);
};
function control(f, val) {
  let el, get;
  if (f.t === "bool") { el = h("input", { type: "checkbox", checked: val ?? f.d ?? false }); get = () => el.checked; }
  else if (f.link) {
    el = h("select", {}, h("option", { value: "" }, "—"), linkValues(f.link, val).map((v) => h("option", { value: v, selected: v === String(val ?? "") }, v)));
    get = () => el.value || null;
  } else if (f.t === "sel" || f.t === "ref") {
    const opts = f.t === "sel" ? f.opts.map((o) => [o, cap(o)]) : refRows(f, val).map((r) => [r.id, labelOf(f.ref, r)]);
    el = h("select", {}, h("option", { value: "" }, f.req && f.t === "sel" ? "Choose…" : "—"), opts.map(([v, l]) => h("option", { value: v, selected: v === val }, l)));
    get = () => el.value || null;
    if (f.t === "ref") el.refresh = (pred) => { const cur = el.value, rows = refRows({ ...f, filter: pred }, null), ok = rows.some((r) => r.id === cur);
      el.replaceChildren(h("option", { value: "" }, "—"), ...rows.map((r) => h("option", { value: r.id, selected: r.id === cur }, labelOf(f.ref, r)))); if (!ok) el.value = ""; };
  } else {
    const type = f.t === "date" ? "date" : f.t === "ts" ? "datetime-local" : f.t === "num" || f.t === "int" ? "number" : "text";
    el = h("input", { type, value: val ?? "", step: f.t === "int" ? "1" : f.t === "num" ? "any" : null, inputmode: f.t === "num" ? "decimal" : f.t === "int" ? "numeric" : null, min: f.min, max: f.max, autocomplete: "off" });
    get = () => { const x = el.value.trim(); if (x === "") return null; return f.t === "num" || f.t === "int" ? (isNum(x) ? +x : x) : x; };
  }
  return { el, get, set: (v) => { if (f.t === "bool") el.checked = !!v; else el.value = v ?? ""; } };
}
/** opts: { title, defaults, hide, onSaved(row), next: true shows "Save and add next" } */
export function formSheet(t, row, opts = {}) {
  const S = SC(t), base = { ...Object.fromEntries(S.fields.filter((f) => f.d !== undefined).map((f) => [f.n, f.d])), ...(opts.defaults || {}), ...(row || {}) };
  const cs = {}, msgs = {}, wrap = {};
  const body = h("div", { class: "form" }, S.fields.filter((f) => !(opts.hide || []).includes(f.n)).map((f) => {
    const c = cs[f.n] = control(opts.refFilter?.[f.n] ? { ...f, filter: opts.refFilter[f.n] } : f, base[f.n]); const m = msgs[f.n] = h("div", { class: "err" });
    const locked = f.lock && row?.id && Auth.role() !== "admin"; if (locked) c.el.disabled = true;
    return wrap[f.n] = h("label", { class: "fld" + (f.t === "bool" ? " chk" : "") }, h("span", {}, f.l, f.req ? h("b", { class: "req" }, " *") : "", f.lock ? h("small", { class: "muted", title: "Locked once saved" }, " 🔒") : ""), c.el, m);
  }));
  const collect = () => { const v = { ...base }; for (const [k, c] of Object.entries(cs)) v[k] = c.get(); return v; };
  const auto = AUTO[t] || [];
  for (const k of auto) if (cs[k]) { cs[k].el.disabled = true; cs[k].el.title = "Filled in by the app"; }
  const deps = () => { const v = collect(); for (const [k, c] of Object.entries(cs)) { if (!c.el.refresh) continue; const p = depFilter(t, k, v), q = opts.refFilter?.[k]; if (p || q) c.el.refresh((r) => (!p || p(r)) && (!q || q(r))); } };
  const fill = () => {                      // work out what can be worked out, never over a typed value; app-filled fields always follow the others
    deps();
    const d = derive(t, collect());
    for (const [k, c] of Object.entries(cs)) if (auto.includes(k) ? (d[k] ?? null) !== (c.get() ?? null) : (c.get() == null || c.get() === "") && d[k] != null && d[k] !== "") { if (c.el.refresh && d[k]) c.el.refresh(null); c.set(d[k]); }
  };
  body.addEventListener("change", fill); setTimeout(fill, 0);
  const go = async (close, again) => {
    const v = derive(t, collect()), e = check(t, v, row);
    for (const k of Object.keys(msgs)) { msgs[k].textContent = e[k] || ""; wrap[k].classList.toggle("bad", !!e[k]); }
    const bad = Object.keys(e);
    if (bad.length) { const first = bad.find((k) => wrap[k]); if (first) wrap[first].scrollIntoView({ block: "center" }); else toast(Object.values(e)[0], true); return; }
    const saved = await DB.save(t, Object.fromEntries(S.fields.map((f) => [f.n, v[f.n] ?? null])), row);
    toast("Saved"); opts.onSaved?.(saved);
    if (again) { for (const [k, c] of Object.entries(cs)) if (!(opts.keep || []).includes(k)) c.set(S.fields.find((f) => f.n === k).d ?? null); Object.assign(base, { id: undefined }); row = null; (opts.afterNext || (() => {}))(cs, saved); }
    else close();
  };
  if (!canWriteTable(t)) { body.querySelectorAll("input,select,textarea,button").forEach((e) => (e.disabled = true)); return sheet((row ? "" : "New ") + S.title.replace(/s$/, "") + " (View Only)", body, [{ label: "Close", onclick: (c) => c() }]); }
  const acts = [{ label: "Cancel", onclick: (c) => c() }];
  if (opts.next && !row) acts.push({ label: "Save and add next", onclick: (c) => go(c, true) });
  acts.push({ label: "Save", cls: "primary", onclick: (c) => go(c, false) });
  return sheet(opts.title || (row ? "Edit " : "New ") + S.title.replace(/s$/, "").toLowerCase(), body, acts);
}
