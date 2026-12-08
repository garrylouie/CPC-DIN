// User enrollment (Master data → Users): administrators enroll people by email, set their role, position and department, and turn access off or on.
// Everything goes through server functions that check the caller is an active administrator; nobody else can read the user list.
import * as Auth from "./auth.js";
import { h, card, btn, toast, sheet, confirmBox } from "./ui.js";
import { kpiCards } from "./prodcharts.js";
import { MODULES, LEVELS, defaults } from "./access.js";

export const ROLES = [
  ["admin", "Administrator", "Everything, plus user enrollment, Master data structure and unlocking row order"],
  ["president", "President", "Top management: dashboards only (Executive Dashboard, module dashboards) and Planning with program budgets, all view only"],
  ["gm", "General Manager", "Top management: views everything (every module, tab, output and Master Data) including program budgets; cannot enter or change data"],
  ["om", "Operations Manager", "All modules; approves late trip tickets and laytime completion; sees incentive rates"],
  ["rmm", "Resident Mine Manager", "All modules; sees incentive rates"],
  ["hra_head", "HRA Head", "All modules; sees incentive rates"],
  ["superintendent", "Superintendent", "All modules: entry and reports"],
  ["supervisor", "Supervisor", "All modules: entry and reports"],
  ["encoder", "Encoder", "All modules: data entry"],
  ["viewer", "Viewer", "All modules: data entry and reports (read-only screens come with role permissions)"]];
export const roleLabel = (k) => ROLES.find((r) => r[0] === k)?.[1] || k || "–";
const DEPTS = ["Operations", "MPD", "SMD", "EMD", "SCM", "HRA", "ENV / MPE", "Admin", "Assay", "Exploration", "Finance", "Security", "Safety", "CRD (Community Relations)", "GEO"];
const fmt = (t) => (t ? new Date(t).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "–");

/** enroll or edit form. u = existing row (from admin_users) or null for a new enrollment */
function userSheet(u, done) {
  const isNew = !u, me = Auth.session()?.user?.id;
  const f = (label, el, hint) => h("label", { class: "fld" }, h("span", {}, label), el, hint ? h("small", { class: "muted" }, hint) : "");
  const email = h("input", { type: "email", value: u?.email || "", placeholder: "name@company.com", disabled: !isNew });
  const name = h("input", { value: u?.full_name || "", placeholder: "Full name" });
  const role = h("select", {}, ROLES.map(([k, l]) => h("option", { value: k, selected: k === (u?.role || "encoder") }, l)));
  const pos = h("input", { value: u?.position || "", placeholder: "e.g. Mine Engineer" });
  const dl = h("datalist", { id: "deptlist" }, DEPTS.map((d) => h("option", { value: d })));
  const dept = h("input", { value: u?.department || "", list: "deptlist", placeholder: "e.g. MPD" });
  const phone = h("input", { value: u?.phone || "", placeholder: "Optional" });
  const active = h("input", { type: "checkbox", checked: u ? u.active || u.status === "Not enrolled" || u.status === "Invited" : true });
  const what = h("p", { class: "small muted" }, "");
  const desc = () => { what.textContent = ROLES.find((r) => r[0] === role.value)?.[2] || ""; }; role.onchange = desc; desc();
  const self = u?.id && u.id === me;
  // module access (enrolled users only): Role default / No access / View / Edit per module
  const enrolled = u?.id && u.status !== "Not enrolled" && u.status !== "Invited";
  const accSel = {}, accBox = h("div", { class: "access-grid" });
  const lvlName = (k) => LEVELS.find((x) => x[0] === k)?.[1] || k;
  const fillAcc = (cur) => { accBox.replaceChildren(...MODULES.flatMap(([m, l]) => { const d = defaults(role.value)[m];
    const sl = accSel[m] = h("select", { disabled: role.value === "admin" || self, "data-mod": m }, h("option", { value: "default" }, `Role default (${lvlName(role.value === "admin" ? "edit" : d)})`), ...LEVELS.map(([k, n]) => h("option", { value: k, selected: cur?.[m] === k }, n)));
    return [h("span", {}, l), sl]; })); };
  let accNow = {};
  if (enrolled) { fillAcc({}); Auth.rpc("admin_user_access", { p_id: u.id }).then((a) => { accNow = a || {}; fillAcc(accNow); }).catch(() => accBox.prepend(h("p", { class: "small badtxt", style: "grid-column:1/-1" }, "Access settings need the latest server update (migration 034)."))); }
  const roleChange = role.onchange; role.onchange = () => { roleChange?.(); if (enrolled) { const cur = Object.fromEntries(Object.entries(accSel).map(([m, e]) => [m, e.value])); fillAcc(cur); } };
  if (self) { role.disabled = true; active.disabled = true; }
  const body = h("div", {}, h("div", { class: "form" }, f("Email", email, isNew ? "The address they sign in with" : ""), f("Full name", name), f("Role", role), f("Position", pos), f("Department", dept), dl, f("Phone", phone)), what,
    u && u.status !== "Not enrolled" && u.status !== "Invited" ? h("label", { class: "row", style: "gap:8px;margin-top:6px" }, active, "Access is active", self ? h("span", { class: "muted small" }, " (you cannot remove your own access)") : "") : "",
    enrolled ? h("div", { class: "acc" }, h("h4", { style: "margin:14px 0 2px" }, "Module Access"), h("p", { class: "small muted" }, "No Access hides the module; View shows it without changes; Edit allows entries. Registers stay readable to everyone because the entry screens pick from them; changing them needs Master Data = Edit. Administrators always have Edit."), accBox) : "",
    !enrolled && !isNew ? h("p", { class: "small muted" }, "Module access can be set once the person has signed in.") : "",
    isNew ? h("p", { class: "small muted" }, "Module access can be set after their first sign-in. If this email already has an account, access starts now. If not, they are invited: access starts the first time they create an account with this email.") : "");
  const save = async (close) => {
    if (!name.value.trim()) return toast("Enter the full name", true);
    try {
      if (isNew || u.status === "Not enrolled" || u.status === "Invited") {
        const r = await Auth.rpc("admin_enroll", { p_email: email.value.trim(), p_full_name: name.value.trim(), p_role: role.value, p_position: pos.value.trim() || null, p_department: dept.value.trim() || null, p_phone: phone.value.trim() || null });
        toast(r === "enrolled" ? "Enrolled: they can sign in now" : "Invited: access starts at their first sign-in with this email");
      } else {
        await Auth.rpc("admin_update_user", { p_id: u.id, p_full_name: name.value.trim(), p_role: role.value, p_position: pos.value.trim() || null, p_department: dept.value.trim() || null, p_phone: phone.value.trim() || null, p_active: active.checked });
        if (enrolled && !self && role.value !== "admin") { const acc = Object.fromEntries(Object.entries(accSel).map(([m, e]) => [m, e.value]).filter(([, v]) => v !== "default"));
          await Auth.rpc("admin_set_access", { p_id: u.id, p_access: acc }); }
        toast("User updated");
      }
      close(); done();
    } catch (e) { toast(e.message, true); }
  };
  sheet(isNew ? "Enroll user" : u.status === "Not enrolled" ? "Enroll " + u.email : "Edit user", body, [{ label: "Cancel", onclick: (c) => c() }, { label: isNew || u.status === "Not enrolled" ? "Enroll" : "Save", cls: "primary", onclick: save }]);
}

export function usersPage(root) {
  if (Auth.role() !== "admin") return root.append(card("User enrollment", h("p", { class: "muted" }, "Only an administrator can enroll users and change their access. Ask your administrator to add or change an account.")));
  const out = h("div", {}), q = h("input", { class: "search", placeholder: "Search name, email, position or department" });
  const fs = h("select", {}, ["All statuses", "Active", "Invited", "Not enrolled", "Inactive"].map((x) => h("option", { value: x }, x)));
  const fr = h("select", {}, [h("option", { value: "" }, "All roles"), ...ROLES.map(([k, l]) => h("option", { value: k }, l))]);
  let rows = [];
  const draw = () => {
    const t = q.value.trim().toLowerCase(), L = rows.filter((u) => (fs.value === "All statuses" || u.status === fs.value) && (!fr.value || u.role === fr.value) && (!t || [u.full_name, u.email, u.position, u.department].some((x) => String(x || "").toLowerCase().includes(t))))
      .sort((a, b) => ["Not enrolled", "Invited", "Active", "Inactive"].indexOf(a.status) - ["Not enrolled", "Invited", "Active", "Inactive"].indexOf(b.status) || String(a.full_name || a.email).localeCompare(String(b.full_name || b.email)));
    const n = (s) => rows.filter((u) => u.status === s).length;
    out.replaceChildren(
      kpiCards([{ label: "Active users", value: String(n("Active")), sub: `${rows.filter((u) => u.status === "Active" && u.role === "admin").length} administrator(s)` }, { label: "Invited", value: String(n("Invited")), sub: "access starts at first sign-in" },
        { label: "Signed up, not enrolled", value: String(n("Not enrolled")), sub: n("Not enrolled") ? "waiting for your approval" : "none waiting", tone: n("Not enrolled") ? "bad" : "" }, { label: "Inactive", value: String(n("Inactive")), sub: "access turned off" }]),
      h("div", { class: "tbl" }, h("table", { class: "rep-t" }, h("thead", {}, h("tr", {}, ["Name", "Email", "Role", "Position", "Department", "Status", "Last sign-in", ""].map((x) => h("th", {}, x)))),
        h("tbody", {}, L.length ? L.map((u) => h("tr", { onclick: () => userSheet(u, load) },
          h("td", {}, h("b", {}, u.full_name || "–")), h("td", {}, u.email), h("td", {}, u.status === "Not enrolled" ? "–" : roleLabel(u.role)), h("td", {}, u.position || "–"), h("td", {}, u.department || "–"),
          h("td", {}, h("span", { class: "ustat " + u.status }, u.status)), h("td", {}, fmt(u.last_sign_in_at)),
          h("td", { onclick: (e) => e.stopPropagation() }, u.status === "Not enrolled" ? btn("Enroll", () => userSheet(u, load), "primary")
            : u.status === "Invited" ? btn("Cancel invite", async () => { if (!(await confirmBox(`Cancel the invitation for ${u.email}? They will not get access when they sign up.`, "Cancel invite"))) return; try { await Auth.rpc("admin_cancel_invite", { p_email: u.email }); toast("Invitation cancelled"); load(); } catch (e) { toast(e.message, true); } })
            : u.id === Auth.session()?.user?.id ? h("span", { class: "muted small" }, "You")
            : btn(u.active ? "Deactivate" : "Reactivate", async () => {
              if (u.active && !(await confirmBox(`Turn off access for ${u.full_name || u.email}? They will no longer see or send any data. Entries they already sent stay.`, "Deactivate"))) return;
              try { await Auth.rpc("admin_update_user", { p_id: u.id, p_full_name: u.full_name, p_role: u.role, p_position: u.position, p_department: u.department, p_phone: u.phone, p_active: !u.active }); toast(u.active ? "Access turned off" : "Access turned on"); load(); } catch (e) { toast(e.message, true); } }, u.active ? "danger" : "")))) : [h("tr", {}, h("td", { colspan: 8, class: "muted" }, "No users match."))]))));
  };
  const load = async () => {
    out.replaceChildren(h("p", { class: "muted" }, "Loading users…"));
    try { rows = await Auth.rpc("admin_users"); draw(); } catch (e) { out.replaceChildren(h("p", { class: "badtxt" }, e.message)); }
  };
  for (const el of [q, fs, fr]) el.oninput = el.onchange = draw;
  root.append(card("Users and access", h("p", { class: "muted small" }, "Enroll people by email and give each one a role. Only enrolled, active users can open the app or send data. The user list needs internet."),
    h("div", { class: "bar" }, q, fs, fr, btn("+ Enroll user", () => userSheet(null, load), "primary"), btn("Refresh", load)), out),
    card("Roles", h("div", { class: "tbl" }, h("table", { class: "rep-t small" }, h("thead", {}, h("tr", {}, ["Role", "What it allows"].map((x) => h("th", {}, x)))), h("tbody", {}, ROLES.map(([, l, d]) => h("tr", {}, h("td", {}, h("b", {}, l)), h("td", {}, d))))))));
  load();
}
