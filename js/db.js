// Local store (IndexedDB) with an outbox. The stores are created from the schema, so adding a table never needs a manual version bump:
// if an existing database lacks a store, it is reopened one version higher and the missing stores are created.
import { SCHEMA } from "./schema.js";
import { uid, nowIso } from "./util.js";
import { canWriteTable, moduleOf, MODULES } from "./access.js";
const guard = (t) => { if (!canWriteTable(t)) throw new Error(`View only: you have no edit access to ${MODULES.find((m) => m[0] === moduleOf(t))?.[1] || "this module"}. Ask the administrator.`); };
export const TABLES = Object.keys(SCHEMA);
const STORES = [...TABLES, "outbox", "meta"];
let idb; const cache = {}; const subs = new Set();
const open = (v) => new Promise((res, rej) => {
  const r = v ? indexedDB.open("cpcdin", v) : indexedDB.open("cpcdin");
  r.onupgradeneeded = () => { const d = r.result; for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: s === "outbox" ? "key" : s === "meta" ? "k" : "id" }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = (s, mode = "readonly") => idb.transaction(s, mode).objectStore(s);
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export async function init() {
  let d = await open();
  if (STORES.some((s) => !d.objectStoreNames.contains(s))) { const v = d.version + 1; d.close(); d = await open(v); }
  idb = d;
  for (const t of TABLES) cache[t] = new Map((await req(tx(t).getAll())).map((r) => [r.id, r]));
}
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const notify = (t) => subs.forEach((f) => f(t));
export const all = (t) => [...cache[t].values()];
export const live = (t) => all(t).filter((r) => !r.deleted_at);
export const get = (t, id) => cache[t].get(id) || null;
const outbox = (t, id) => ({ key: t + "|" + id, table: t, id, at: Date.now() });
/** create or edit a row; the edit is kept locally at once and queued for the server */
export async function save(t, fields, existing = null) {
  guard(t);
  const row = { ...(existing || { id: uid() }), ...fields, edited_at: nowIso() };
  for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
  cache[t].set(row.id, row);
  await req(tx(t, "readwrite").put(row)); await req(tx("outbox", "readwrite").put(outbox(t, row.id)));
  notify(t); return row;
}
export const softDelete = (t, row) => save(t, { deleted_at: nowIso() }, row);
export async function saveMany(t, list) {   // one transaction for imports
  guard(t);
  const d = idb.transaction([t, "outbox"], "readwrite"); const s = d.objectStore(t), o = d.objectStore("outbox"); const out = [];
  for (const [fields, existing] of list) {
    const row = { ...(existing || { id: uid() }), ...fields, edited_at: nowIso() };
    for (const k of Object.keys(row)) if (row[k] === undefined) delete row[k];
    cache[t].set(row.id, row); s.put(row); o.put(outbox(t, row.id)); out.push(row);
  }
  await new Promise((res, rej) => { d.oncomplete = res; d.onerror = () => rej(d.error); });
  notify(t); return out;
}
export const outboxAll = () => req(tx("outbox").getAll());
export const outboxDrop = async (keys) => { const s = tx("outbox", "readwrite"); for (const k of keys) s.delete(k); await new Promise((r) => (s.transaction.oncomplete = r)); };
export const outboxMark = (item, err) => req(tx("outbox", "readwrite").put({ ...item, err, failed: true, retry: false }));
export const outboxRetry = (item) => req(tx("outbox", "readwrite").put({ ...item, retry: true }));
export const metaGet = async (k) => (await req(tx("meta").get(k)))?.v ?? null;
export const metaSet = (k, v) => req(tx("meta", "readwrite").put({ k, v }));
/** rows from the server: never overwrite a newer local edit that is still waiting to be sent */
export async function applyServer(t, rows) {
  const pend = new Set((await outboxAll()).filter((o) => o.table === t).map((o) => o.id));
  const s = tx(t, "readwrite"); let n = 0;
  for (let r of rows) {
    if (r.extra && typeof r.extra === "object") { const { extra, ...rest } = r; r = { ...rest, ...extra }; } else delete r.extra;
    const mine = cache[t].get(r.id);
    if (mine && pend.has(r.id) && mine.edited_at > r.edited_at) continue;
    if (mine && mine.updated_at === r.updated_at && mine.edited_at === r.edited_at && !!mine.deleted_at === !!r.deleted_at) continue;   // same row again (pull overlap): nothing to redraw
    cache[t].set(r.id, r); s.put(r); n++;
  }
  await new Promise((res) => (s.transaction.oncomplete = res));
  if (n) notify(t); return n;
}
export async function wipeLocal() { for (const t of [...TABLES, "outbox", "meta"]) await req(tx(t, "readwrite").clear()); for (const t of TABLES) cache[t].clear(); TABLES.forEach(notify); }
