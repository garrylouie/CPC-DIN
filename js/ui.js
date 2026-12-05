// DOM helpers: h(), toast, sheet (modal), confirm.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
export const card = (title, ...kids) => h("section", { class: "card" }, title ? h("h3", {}, title) : null, ...kids);
export const btn = (label, onclick, cls = "") => h("button", { class: "btn " + cls, type: "button", onclick }, label);
export const chip = (text, cls = "") => h("span", { class: "chip " + cls }, text);
export function toast(msg, bad = false) {
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 2500);
}
export function sheet(title, body, actions = []) {
  const close = () => back.remove();
  const back = h("div", { class: "back", onmousedown: (e) => { if (e.target === back) close(); } },
    h("div", { class: "sheet" }, h("div", { class: "sh-head" }, h("h3", {}, title), h("button", { class: "x", type: "button", onclick: close, "aria-label": "Close" }, "×")),
      h("div", { class: "sh-body" }, body), h("div", { class: "sh-foot" }, actions.map((a) => a.nodeType ? a : btn(a.label, () => a.onclick(close), a.cls)))));
  document.body.append(back);
  return close;
}
export const confirmBox = (msg, yes = "Confirm") => new Promise((res) => {
  const c = sheet("Please confirm", h("p", {}, msg), [{ label: "Cancel", onclick: (cl) => { cl(); res(false); } }, { label: yes, cls: "danger", onclick: (cl) => { cl(); res(true); } }]);
});

/** Title Case for titles, menus, tabs and buttons: "Daily laytime report" → "Daily Laytime Report".
 *  Short joining words stay small (except first); words that already carry capitals, digits or symbols (WMT, B/L, EUR, 2026) are kept as typed. */
const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "per", "the", "to", "vs", "via", "with", "from", "into", "nor"]);
export const tc = (s) => String(s).replace(/[A-Za-z][A-Za-z']*/g, (w, i, all) => {
  const first = !/[A-Za-z]/.test(all.slice(0, i));
  if (w !== w.toLowerCase()) return w;                         // has capitals already
  if (!first && SMALL.has(w) && !/[(:–]\s*$/.test(all.slice(Math.max(0, i - 2), i))) return w;
  if (i > 0 && /[A-Za-z0-9]['’]?$/.test(all.slice(i - 1, i))) return w;   // inside a word such as 2nd
  return w[0].toUpperCase() + w.slice(1);
});
const TC_SEL = ".navitem span, header.top h1, header.top .crumb, .tabs button, .seg button, button.btn, .card > h3, .sh-head h3, .ctitle, .dtitle, .klab, .side .grp, .home-grid .lbl, .rep-title, .rtitle";
const fixText = (el) => { for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { const v = tc(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } };
const fixTree = (el) => { if (el.matches?.(TC_SEL)) fixText(el); el.querySelectorAll?.(TC_SEL).forEach(fixText); };
if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType === 1) fixTree(n); else if (n.nodeType === 3 && n.parentElement?.matches(TC_SEL)) fixText(n.parentElement); } })
    .observe(document.documentElement, { childList: true, subtree: true });
}
