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
