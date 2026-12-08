// Email + password sign-in against Supabase Auth. The session lives in localStorage; the app still opens offline with an old session.
import { SUPABASE_URL as URL, SUPABASE_KEY as KEY } from "./config.js";
import * as Access from "./access.js";
const SK = "cpcdin_session", RK = "cpcdin_role";
export const session = () => { try { return JSON.parse(localStorage.getItem(SK) || "null"); } catch { return null; } };
export const role = () => localStorage.getItem(RK) || null;
const H = { apikey: KEY, "Content-Type": "application/json" };
async function call(path, body) {
  let r; try { r = await fetch(`${URL}/auth/v1/${path}`, { method: "POST", headers: H, body: JSON.stringify(body) }); } catch { throw new Error("No connection. Sign-in needs internet the first time."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.msg || j.message || "Sign-in failed");
  return j;
}
function keep(j) {
  const s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: { id: j.user?.id, email: j.user?.email } };
  localStorage.setItem(SK, JSON.stringify(s)); return s;
}
export async function signIn(email, password) { return keep(await call("token?grant_type=password", { email, password })); }
export async function signUp(email, password) {
  const j = await call("signup", { email, password });
  if (!j.access_token) throw new Error("Account created. Confirm it from the email Supabase sent, then sign in.");
  return keep(j);
}
/** Forgot password: Supabase emails a link that opens this app with a one-time recovery token. Never says whether the email has an account. */
export async function recover(email) { await call(`recover?redirect_to=${encodeURIComponent(location.origin + location.pathname)}`, { email }); }
/** the recovery token Supabase put in the address after the emailed link was opened: { access_token, refresh_token, expires_in } | { error } | null */
export function recoveryFromUrl() {
  const q = new URLSearchParams((location.hash || "").replace(/^#/, "")); if (!q.get("access_token") && !q.get("error_description")) return null;
  if (q.get("error_description")) return { error: q.get("error_description").replace(/\+/g, " ") };
  return q.get("type") === "recovery" ? { access_token: q.get("access_token"), refresh_token: q.get("refresh_token"), expires_in: +q.get("expires_in") || 3600 } : null;
}
/** set a new password with a recovery token (rec) or, when rec is null, for the signed-in person */
export async function setPassword(password, rec = null) {
  const tok = rec ? rec.access_token : await token();
  let r; try { r = await fetch(`${URL}/auth/v1/user`, { method: "PUT", headers: { ...H, Authorization: `Bearer ${tok}` }, body: JSON.stringify({ password }) }); } catch { throw new Error("No connection: changing the password needs internet"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.msg || j.message || "The password was not changed");
  if (rec) keep({ ...rec, user: { id: j.id, email: j.email } });
  return j;
}
let refreshing = null;
export async function token() {
  const s = session(); if (!s) throw new Error("Not signed in");
  if (s.expires_at - Date.now() / 1000 > 60) return s.access_token;
  refreshing = refreshing || call("token?grant_type=refresh_token", { refresh_token: s.refresh_token }).then(keep).finally(() => (refreshing = null));
  return (await refreshing).access_token;
}
export function signOut() { localStorage.removeItem(SK); localStorage.removeItem(RK); Access.keep(null); }
/** the person's role on the server, or null when they are not an active member. The very first person to sign in becomes the admin;
 *  someone an admin enrolled by email before they had an account gets access at their first sign-in. */
export async function membership() {
  const tok = await token(); const h = { ...H, Authorization: `Bearer ${tok}` };
  const get = async () => { const r = await fetch(`${URL}/rest/v1/app_user?select=role,active&id=eq.${session().user.id}`, { headers: h }); if (!r.ok) throw new Error("Could not check access"); const u = (await r.json())[0]; return u && u.active !== false ? u.role : null; };
  let rl = await get();
  if (!rl) { await fetch(`${URL}/rest/v1/rpc/claim_admin`, { method: "POST", headers: h, body: "{}" }); await fetch(`${URL}/rest/v1/rpc/claim_invite`, { method: "POST", headers: h, body: "{}" }); rl = await get(); }
  if (rl) localStorage.setItem(RK, rl); else localStorage.removeItem(RK);
  if (rl) { try { const r = await fetch(`${URL}/rest/v1/rpc/my_access`, { method: "POST", headers: h, body: "{}" }); if (r.ok) Access.keep(await r.json()); } catch { /* keep the last known levels */ } } else Access.keep(null);
  return rl;
}
/** call a server function (RPC) as the signed-in user; throws the server's message */
export async function rpc(fn, args = {}) {
  const tok = await token();
  let r; try { r = await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...H, Authorization: `Bearer ${tok}` }, body: JSON.stringify(args) }); } catch { throw new Error("No connection: this needs internet"); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.message || j?.hint || "The server refused the request");
  return j;
}
