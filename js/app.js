// CPC-DIN shell: sign-in, access check, navigation, sync status, update handling.
import * as DB from "./db.js";
import * as Auth from "./auth.js";
import * as Sync from "./sync.js";
import * as V from "./views.js";
import { h, card, btn, toast, confirmBox } from "./ui.js";
import { VERSION } from "./config.js";
import { ROUTE_MODULE, canView, dashOnly, entryOnly, isMobile } from "./access.js";
import { planning } from "./planning.js";

const ROUTES = { home: ["Executive Dashboard", V.home], plan: ["Planning", planning], production: ["Material Movement", V.production], smd: ["Shipping", V.smd], equipment: ["Equipment", V.equipment], scm: ["Supply Chain", V.supply],
  manpower: ["Manpower", V.manpower], more: ["System Administration", V.more], master: ["Master Data", V.master] };
/** left sidebar: [group, [[label, route, [pref key, value] | null, icon]]]. Items that share a route open a different tab of that page. */
const SIDE = [
  ["Overview", [["Executive dashboard", "home", null, "grid"], ["Planning", "plan", null, "target"]]],
  ["Operations", [["Material movement", "production", null, "truck"], ["Equipment", "equipment", null, "gear"]]],
  ["Shipping", [["Shipping dashboard", "smd", ["smd_mod", "dash"], "grid"], ["Shipments", "smd", ["smd_mod", "entry"], "ship"], ["Daily laytime", "smd", ["smd_mod", "laytime"], "clock"], ["Completed shipments", "smd", ["smd_mod", "done"], "check"], ["Sea crafts", "smd", ["smd_mod", "crafts"], "anchor"], ["Shipping output", "smd", ["smd_mod", "reports"], "doc"]]],
  ["Supply chain", [["Fuel", "scm", ["scm_mod", "fuel"], "fuel"], ["Warehouse", "scm", ["scm_mod", "wh"], "box"]]],
  ["People", [["Manpower", "manpower", null, "people"]]],
  ["Administration", [["Master data", "master", ["mgroup", "!Users"], "db"], ["User enrollment", "master", ["mgroup", "Users"], "user"], ["System Administration", "more", null, "cog"]]]];
const ICON = { target: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z", grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z", truck: "M1 4h14v11H1zM15 8h4l3 3v4h-7zM5.5 18.5a2 2 0 1 0 0 .1M18.5 18.5a2 2 0 1 0 0 .1", gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  ship: "M2 20c2 1 4 1 6 0s4-1 6 0 4 1 6 0M4 17l-1-5h18l-2 5M12 3v9M8 7h8", clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2", check: "M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3", anchor: "M12 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 22V8M5 12H2a10 10 0 0 0 20 0h-3",
  fuel: "M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18M3 22h12M15 8h2a2 2 0 0 1 2 2v7a2 2 0 0 0 4 0V9l-3-3M6 7h6", box: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8", people: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  db: "M12 8c5 0 9-1.3 9-3s-4-3-9-3-9 1.3-9 3 4 3 9 3zM3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3", user: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6", cog: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  menu: "M3 6h18M3 12h18M3 18h18", doc: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8M8 9h2", sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4", moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z", side: "M3 3h18v18H3zM9 3v18" };
export const icon = (k) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.8"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", ICON[k] || ""); s.append(p); return s; };
const pv = (k, d) => localStorage.getItem("cpcdin_" + k) || d;
const isOnItem = (r, it) => { if (it[1] !== r) return false; if (!it[2]) return true; const [k, v] = it[2], cur = pv(k, k === "smd_mod" ? "entry" : k === "scm_mod" ? "fuel" : "Master data");
  return v.startsWith("!") ? cur !== v.slice(1) : cur === v; };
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
  const forgot = async () => { msg.className = "badtxt"; msg.textContent = ""; if (!email.value.trim()) return void (msg.textContent = "Enter your email above first, then press Forgot password.");
    try { await Auth.recover(email.value.trim()); msg.className = "muted"; msg.textContent = "If this email has an account, a reset link has been sent to it. Open the link on this device to set a new password. Check the spam folder too."; } catch (e) { msg.textContent = e.message; } };
  screen(h("div", { class: "login" }, h("div", { class: "box" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("h1", {}, "CPC-DIN"), h("p", { class: "muted" }, "Sign in"), email, pw, msg,
    btn("Sign in", go(Auth.signIn), "primary"), btn("Forgot password?", forgot),
    h("p", { class: "muted small" }, "First time? The first account created becomes the administrator."), btn("Create account", go(Auth.signUp)))));
}
/** opened from the emailed reset link: the person types a new password; nothing else is shown until it is set */
function newPassword(rec) {
  history.replaceState(null, "", location.pathname + location.search);   // the one-time token must not stay in the address bar
  if (rec.error) return screen(h("div", { class: "login" }, h("div", { class: "box" }, h("h1", {}, "Reset link not valid"), h("p", { class: "badtxt" }, rec.error + ". Reset links work once and expire; ask for a new one."), btn("Back to sign in", login, "primary"))));
  const a = h("input", { type: "password", placeholder: "New password", autocomplete: "new-password" }), b = h("input", { type: "password", placeholder: "Repeat new password", autocomplete: "new-password" }), msg = h("p", { class: "badtxt" });
  const save = async () => { msg.textContent = ""; if (a.value.length < 6) return void (msg.textContent = "Use at least 6 characters."); if (a.value !== b.value) return void (msg.textContent = "The two passwords are not the same.");
    try { const j = await Auth.setPassword(a.value, rec); if (localStorage.getItem("cpcdin_uid") && localStorage.getItem("cpcdin_uid") !== j.id) await DB.wipeLocal(); localStorage.setItem("cpcdin_uid", j.id); boot(); } catch (e) { msg.textContent = e.message; } };
  screen(h("div", { class: "login" }, h("div", { class: "box" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("h1", {}, "Set a new password"), a, b, msg, btn("Save password", save, "primary"), btn("Cancel", login))));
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
export const theme = () => localStorage.getItem("cpcdin_theme") || "light";
const setTheme = (t) => { localStorage.setItem("cpcdin_theme", t); document.documentElement.dataset.theme = t; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#08121F" : "#10243A"); };
setTheme(theme());
const yearsAvail = () => { const now = new Date().getFullYear(), ys = new Set([now, now + 1]);
  for (const [t, f] of [["fuel_txn", "txn_date"], ["eur", "eur_date"], ["mpd_production", "period"], ["trip_ticket", "prod_date"]]) for (const r of DB.live(t)) { const y = +String(r[f] || "").slice(0, 4); if (y > 2000) ys.add(y); }
  return [...ys].sort().slice(-3); };
let redraw = () => {};
function shell() {
  const main = h("main", { id: "main" }), dot = h("button", { class: "sync", title: "Sync status: open System Administration", onclick: () => go("more") });
  const items = [], nav = h("nav", {});
  const phoneAdmin = () => dashOnly() && isMobile() && Auth.role() === "admin";   // the administrator can enroll users from a phone
  const allowed = (it) => (!ROUTE_MODULE[it[1]] || canView(ROUTE_MODULE[it[1]])) && !(it[2]?.[1] === "Users" && Auth.role() !== "admin")
    && !(dashOnly() && !(phoneAdmin() && it[2]?.[1] === "Users") && (["master", "more"].includes(it[1]) || (it[1] === "plan" && isMobile()) || (it[1] === "smd" && it[2][1] !== "dash") || (it[1] === "scm" && it[2][1] !== "fuel")))   // dashboards only
    && !(entryOnly() && (["home", "plan"].includes(it[1]) || (it[1] === "smd" && !["entry", "crafts"].includes(it[2][1])) || (it[1] === "scm" && it[2][1] !== "fuel")));   // encoders on a phone: data entry only
  for (const [g, list0] of SIDE) { const list = list0.filter(allowed); if (!list.length) continue; nav.append(h("div", { class: "grp" }, g));
    for (const it of list) { const b = h("button", { class: "navitem", title: it[0], "data-r": it[1], onclick: () => { if (it[2]) localStorage.setItem("cpcdin_" + it[2][0], it[2][1].startsWith("!") ? (pv(it[2][0], "") === it[2][1].slice(1) || !pv(it[2][0], "") ? "Master data" : pv(it[2][0], "")) : it[2][1]);
      document.body.classList.remove("side-open"); go(it[1]); } }, icon(it[3]), h("span", {}, it[0])); items.push([b, it, g]); nav.append(b); } }
  const sideToggle = h("button", { title: "Collapse or expand the menu", onclick: () => { const mini = matchMedia("(max-width:1199px)").matches; document.body.classList.toggle(mini ? "side-wide" : "side-mini"); localStorage.setItem("cpcdin_side", document.body.classList.contains("side-mini") ? "mini" : ""); } }, icon("side"));
  if (localStorage.getItem("cpcdin_side") === "mini") document.body.classList.add("side-mini");
  const side = h("aside", { class: "side" }, h("div", { class: "logo" }, h("img", { src: "icons/icon-192.png", alt: "" }), h("div", {}, h("b", {}, "CPC-DIN"), h("small", {}, "Mining Operations \u00b7 Dinagat"))), nav,
    h("div", { class: "foot" }, h("span", {}, "v" + VERSION), sideToggle));
  const yrs = h("div", { class: "years", title: "Year shown on the dashboards" }), thm = h("button", { class: "iconbtn" });
  const drawYears = () => { const cur = String(localStorage.getItem("cpcdin_year") || new Date().getFullYear() - (new Date().getMonth() < 2 ? 1 : 0));
    yrs.replaceChildren(...yearsAvail().map((y) => h("button", { class: String(y) === cur ? "on" : "", onclick: () => { localStorage.setItem("cpcdin_year", y); drawYears(); dispatchEvent(new CustomEvent("cpc:year", { detail: String(y) })); } }, String(y)))); };
  const drawTheme = () => { thm.replaceChildren(icon(theme() === "dark" ? "sun" : "moon")); thm.title = theme() === "dark" ? "Switch to light" : "Switch to dark"; };
  thm.onclick = () => { setTheme(theme() === "dark" ? "light" : "dark"); drawTheme(); redraw(); };
  const email = Auth.session()?.user?.email || "", ini = email.slice(0, 2).toUpperCase(), roleL = { admin: "Administrator", om: "Operations Manager", rmm: "Resident Mine Manager", hra_head: "HRA Head", superintendent: "Superintendent", supervisor: "Supervisor", encoder: "Encoder", viewer: "Viewer", gm: "General Manager", president: "President" }[Auth.role()] || Auth.role() || "";
  const who = h("button", { class: "who", title: "Account and sync", onclick: () => go("more") }, h("span", { class: "av" }, ini), h("div", {}, h("b", {}, email.split("@")[0]), h("small", {}, roleL)));
  const crumb = h("div", { class: "crumb" }), title = h("h1", {});
  const head = h("header", { class: "top" }, h("button", { class: "hamb", title: "Menu", onclick: () => document.body.classList.toggle("side-open") }, icon("menu")), h("div", { class: "ttl" }, crumb, title), h("div", { class: "tools" }, yrs, thm, dot), who);
  const draw = () => { main.replaceChildren(); let r = route();
    if (entryOnly() && ["home", "plan"].includes(r)) { const first = items.find(([, it]) => !["home", "plan"].includes(it[1])); if (first) { first[0].click(); return; } }
    if (dashOnly() && isMobile() && r === "plan") r = "home";
    if (dashOnly() && r === "master" && phoneAdmin()) { localStorage.setItem("cpcdin_mgroup", "Users"); ROUTES[r][1](main, go, signOut); }
    else if (dashOnly() && r === "master") main.append(card("No Access", h("p", { class: "muted" }, "This role opens dashboards only.")));
    else if (ROUTE_MODULE[r] && !canView(ROUTE_MODULE[r])) main.append(card("No Access", h("p", { class: "muted" }, "The administrator has not given you access to this module.")));
    else ROUTES[r][1](main, go, signOut);
    let cur = null; for (const [b, it, g] of items) { const on = !cur && isOnItem(r, it); b.classList.toggle("on", on); if (on) cur = [it, g]; }
    crumb.textContent = cur ? cur[1] : ""; title.textContent = cur ? cur[0][0] : ROUTES[r][0]; document.title = (cur ? cur[0][0] : ROUTES[r][0]) + " \u2013 CPC-DIN"; main.scrollTop = 0; drawYears(); };
  redraw = draw;
  const st = () => { const s = Sync.status; dot.textContent = !navigator.onLine ? "Offline" : s.error ? "Sync problem" : s.failed ? `${s.failed} refused` : s.busy ? "Syncing\u2026" : s.pending ? `${s.pending} waiting` : "Synced"; dot.className = "sync " + (s.error || s.failed ? "bad" : s.pending || !navigator.onLine ? "warn" : "ok"); };
  Sync.onStatus(st); addEventListener("online", st); addEventListener("offline", st); st();
  window.go = go; screen(h("div", { class: "frame" }, side, h("div", { class: "col" }, head, main)), h("div", { class: "scrim", onclick: () => document.body.classList.remove("side-open") }));
  addEventListener("hashchange", draw); drawTheme(); draw();
}
const go = (r) => { if (route() === r && location.hash === "#" + r) return redraw(); location.hash = r; };
async function boot() {
  await DB.init();
  const rec = Auth.recoveryFromUrl(); if (rec) return newPassword(rec);
  if (!Auth.session()) return login();
  let role = Auth.role(); try { role = await Auth.membership(); } catch { /* offline: keep what the last sign-in found */ }
  if (!role) return noAccess();
  shell(); Sync.start();
  if (!boot.mq && typeof matchMedia === "function") { boot.mq = matchMedia("(max-width: 759px)"); boot.mq.addEventListener("change", () => { if (Auth.session() && Auth.role()) shell(); }); }   // phone <-> desktop layout: rebuild the menu
}
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
}
boot().catch((e) => screen(h("div", { class: "login" }, h("div", { class: "box" }, h("h1", {}, "Could not start"), h("p", { class: "badtxt" }, e.message)))));
