// Background sync: push the outbox, pull what changed. Local edits are never lost: a rejected row stays flagged until it is fixed.
import { SUPABASE_URL as URL, SUPABASE_KEY as KEY } from "./config.js";
import { SCHEMA } from "./schema.js";
import { extraOf } from "./fields.js";
import * as DB from "./db.js";
import * as Auth from "./auth.js";
export const status = { pending: 0, failed: 0, last: null, error: null, busy: false };
const subs = new Set(); export const onStatus = (f) => subs.add(f);
const emit = () => subs.forEach((f) => f(status));
const OVERLAP = 60e3;       // pull a minute back: a slower transaction may commit after a faster one
async function api(path, opts = {}) {
  const tok = await Auth.token();
  return fetch(URL + path, { ...opts, headers: { apikey: KEY, Authorization: `Bearer ${tok}`, "Content-Type": "application/json", ...(opts.headers || {}) } });
}
const payload = (t, r) => { const o = { id: r.id, edited_at: r.edited_at, deleted_at: r.deleted_at || null }; for (const f of SCHEMA[t].fields) o[f.n] = r[f.n] ?? null; o.extra = extraOf(r); return o; };
async function post(t, rows) {
  return api(`/rest/v1/${t}?on_conflict=id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows) });
}
async function push() {
  const items = (await DB.outboxAll()).filter((o) => !o.failed || o.retry);
  const byT = {}; for (const o of items) (byT[o.table] ||= []).push(o);
  for (const [t, list] of Object.entries(byT)) {
    for (let i = 0; i < list.length; i += 200) {
      const chunk = list.slice(i, i + 200), rows = chunk.map((o) => DB.get(t, o.id)).filter(Boolean);
      let r = await post(t, rows.map((x) => payload(t, x)));
      if (r.ok) { await DB.outboxDrop(chunk.map((o) => o.key)); continue; }
      if (r.status === 401) throw new Error("Session expired. Sign in again.");
      if (r.status >= 500) throw new Error("Server busy, will retry.");
      for (const o of chunk) {                       // find the row the server refuses, so the rest still go through
        const row = DB.get(t, o.id); if (!row) { await DB.outboxDrop([o.key]); continue; }
        const one = await post(t, [payload(t, row)]);
        if (one.ok) await DB.outboxDrop([o.key]);
        else { const j = await one.json().catch(() => ({})); await DB.outboxMark(o, (j.message || "Rejected by the server") + (j.details ? " " + j.details : "")); }
      }
    }
  }
}
async function pullOne(t) {
  // keyset paging on (updated_at, id): an import writes hundreds of rows with the same updated_at, so paging on the time alone skipped rows
  const cur = await DB.metaGet("cur:" + t), enc = encodeURIComponent;
  let last = null, lastId = null;
  for (;;) {
    const f = last ? `&or=${enc(`(updated_at.gt."${last}",and(updated_at.eq."${last}",id.gt.${lastId}))`)}` : cur ? `&updated_at=gte.${enc(new Date(Date.parse(cur) - OVERLAP).toISOString())}` : "";
    const r = await api(`/rest/v1/${t}?select=*&order=updated_at.asc,id.asc&limit=1000${f}`);
    if (r.status === 401) throw new Error("Session expired. Sign in again.");
    if (!r.ok) throw new Error("Could not read " + t);
    const rows = await r.json(); if (!rows.length) break;
    await DB.applyServer(t, rows);
    last = rows[rows.length - 1].updated_at; lastId = rows[rows.length - 1].id;
    if (rows.length < 1000) break;
  }
  if (last) await DB.metaSet("cur:" + t, last);
}
/** read every table again from the start (keeps entries not yet sent) */
export async function reloadAll() { for (const t of DB.TABLES) await DB.metaSet("cur:" + t, null); return run(); }
async function pull() { for (let i = 0; i < DB.TABLES.length; i += 8) await Promise.all(DB.TABLES.slice(i, i + 8).map(pullOne)); }   // 57 tables: eight at a time
export async function counts() { const o = await DB.outboxAll(); status.pending = o.filter((x) => !x.failed).length; status.failed = o.filter((x) => x.failed).length; emit(); return o; }
let timer = null;
export const kick = () => { clearTimeout(timer); timer = setTimeout(() => run(false), 1200); };   // after a local save: send only, no read-back
let again = false, againRead = false;
export async function run(read = true) {
  if (!Auth.session()) return;
  if (status.busy) { again = true; againRead ||= read; return; }          // something changed during a sync: go round once more when it ends
  if (!navigator.onLine) { status.error = "Offline: entries are saved on this device."; return void (await counts()); }
  status.busy = true; status.error = null; emit();
  try { await push(); if (read) await pull(); status.last = new Date(); }
  catch (e) { status.error = e.message || "Sync failed"; }
  status.busy = false; await counts();
  if (again) { const r = againRead; again = false; againRead = false; return run(r); }
}
export async function retryFailed() { const o = await DB.outboxAll(); for (const x of o.filter((y) => y.failed)) await DB.outboxRetry(x); await run(); }
export async function start() {
  if ((await DB.metaGet("pullv")) !== 2) { for (const t of DB.TABLES) await DB.metaSet("cur:" + t, null); await DB.metaSet("pullv", 2); }   // once: fetch everything again (earlier paging could skip rows)
  DB.subscribe(() => { counts(); kick(); });
  addEventListener("online", () => run()); run();   // no timed pull: tables do not refresh under you; use Sync now (More) for others' entries
}
