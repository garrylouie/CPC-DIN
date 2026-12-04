// CPC-DIN shell: sign-in, access check, navigation, sync status, update handling.
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import * as Sync from "./sync.js";
import * as V from "./views.js";
import { h, card, btn, toast, confirmBox } from "./ui.js";
import { VERSION } from "./config.js";

const ROUTES = { home: ["Home", V.home], production: ["Material Movement", V.production], smd: ["Shipment", V.smd], equipment: ["Equipment", V.equipment], scm: ["Supply Chain", V.supply],
  manpower: ["Manpower", V.manpower], more: ["More", V.more], master: ["Master data", V.master] };
const NAV = ["home", "production", "smd", "equipment", "scm", "manpower", "more"], UNDER = { master: "more" };   // Master data opens from More
const app = document.body;
const screen = (...k) => { app.replaceChildren(...k); };

function login() {
  const email = h("input", { type: "email", placeholder: "Email", autocomplete: "username" }), pw = h("input", { type: "password", placeholder: "Password", autocomplete: "current-password" }), msg = h("p", { class: "badtxt" });
  const go = (fn) => async () => {
    msg.textContent = ""; if (!email.value || pw.value.length < 6) return void (msg.textContent = "Enter your email and a password of at least 6 characters.");
    try {
      const s = await fn(email.value.trim(), pw.value);
      if (localStorage.getItem("cpcdin_uid") && localStorage.getItem("cpcdin_uid") !== s.user.id) await DB.wipeLocal();   // another person's data never stays on this device
      localStorage.setItem("cpcdin_uid", s.user.id); boot();
    } catch (e) { msg.textContent = e.message; }
  };
  screen(h("div", { class: "login" }, h("div", { class: "box" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("h1", {}, "CPC-DIN"), h("p", { class: "muted" }, "Sign in"), email, pw, msg,
    btn("Sign in", go(Auth.signIn), "primary"), h("p", { class: "muted small" }, "First time? The first account created becomes the administrator."), btn("Create account", go(Auth.signUp)))));
}
function noAccess() {
  screen(h("div", { class: "login" }, h("div", { class: "box" }, h("h1", {}, "No access yet"), h("p", {}, "You are signed in as " + (Auth.session()?.user?.email || "") + ", but the administrator has not given you access."), btn("Sign out", signOut))));
}
async function signOut() {
  const o = await Sync.counts(); const n = o.length;
  if (n && !(await confirmBox(`${n} entr${n > 1 ? "ies are" : "y is"} not sent to the server yet and would be lost. Sign out anyway?`, "Sign out"))) return;
  Auth.signOut(); await DB.wipeLocal(); localStorage.removeItem("cpcdin_uid"); location.hash = ""; login();
}
const route = () => { const r = (location.hash || "").slice(1); if (r === "tickets") { localStorage.setItem("cpcdin_mm_mod", "entry"); return "production"; } return ROUTES[r] ? r : "home"; };
/** theme (light / dark) and the year the dashboards show: kept on this device */
export const theme = () => localStorage.getItem("cpcdin_theme") || "dark";
const setTheme = (t) => { localStorage.setItem("cpcdin_theme", t); document.documentElement.dataset.theme = t; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#081428" : "#e9eefb"); };
setTheme(theme());
const yearsAvail = () => { const now = new Date().getFullYear(), ys = new Set([now, now + 1]);
  for (const [t, f] of [["fuel_txn", "txn_date"], ["eur", "eur_date"], ["mpd_production", "period"], ["trip_ticket", "prod_date"]]) for (const r of DB.live(t)) { const y = +String(r[f] || "").slice(0, 4); if (y > 2000) ys.add(y); }
  return [...ys].sort().slice(-3); };
function shell() {
  const main = h("main", { id: "main" }), dot = h("button", { class: "sync", onclick: () => go("more") });
  const top = h("div", { class: "pills topnav" }, NAV.map((k) => h("button", { "data-r": k, onclick: () => go(k) }, ROUTES[k][0])));
  const yrs = h("div", { class: "years" }), thm = h("div", { class: "themes" });
  const drawYears = () => { const cur = String(localStorage.getItem("cpcdin_year") || new Date().getFullYear() - (new Date().getMonth() < 2 ? 1 : 0));
    yrs.replaceChildren(...yearsAvail().map((y) => h("button", { class: String(y) === cur ? "on" : "", title: "Show this year on the dashboards", onclick: () => { localStorage.setItem("cpcdin_year", y); drawYears(); dispatchEvent(new CustomEvent("cpc:year", { detail: String(y) })); } }, String(y)))); };
  const drawTheme = () => thm.replaceChildren(...[["dark", "\u263E", "Dark"], ["light", "\u2600", "Light"]].map(([k, ic, t]) => h("button", { class: theme() === k ? "on" : "", title: t + " theme", onclick: () => { setTheme(k); drawTheme(); } }, ic)));
  const head = h("header", { class: "top" }, h("div", { class: "brand" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("span", {}, "CPC-DIN"), h("span", { class: "sub" }, "Dinagat Operations")), top, h("span", { class: "grow" }), yrs, thm, dot);
  const nav = h("nav", { class: "bottom" }, NAV.map((k) => h("button", { "data-r": k, onclick: () => go(k) }, ROUTES[k][0])));
  const draw = () => { main.replaceChildren(); const r = route(); ROUTES[r][1](main, go, signOut); for (const b of [...nav.querySelectorAll("button"), ...top.querySelectorAll("button")]) b.classList.toggle("on", b.dataset.r === (UNDER[r] || r)); main.scrollTop = 0; drawYears(); };
  const st = () => { const s = Sync.status; dot.textContent = !navigator.onLine ? "Offline" : s.error ? "Sync problem" : s.failed ? `${s.failed} refused` : s.busy ? "Syncing…" : s.pending ? `${s.pending} waiting` : "Synced"; dot.className = "sync " + (s.error || s.failed ? "bad" : s.pending || !navigator.onLine ? "warn" : "ok"); };
  Sync.onStatus(st); addEventListener("online", st); addEventListener("offline", st); st();
  window.go = go; screen(head, main, nav, h("footer", {}, "v" + VERSION)); addEventListener("hashchange", draw); drawTheme(); draw();
}
const go = (r) => { if (route() === r && location.hash === "#" + r) return location.reload(); location.hash = r; };
async function boot() {
  await DB.init();
  if (!Auth.session()) return login();
  let role = Auth.role(); try { role = await Auth.membership(); } catch { /* offline: keep what the last sign-in found */ }
  if (!role) return noAccess();
  shell(); Sync.start();
}
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
}
boot().catch((e) => screen(h("div", { class: "login" }, h("div", { class: "box" }, h("h1", {}, "Could not start"), h("p", { class: "badtxt" }, e.message)))));
