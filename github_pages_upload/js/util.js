// Small helpers shared by every screen.
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
export const nowIso = () => new Date().toISOString();
const p2 = (n) => String(n).padStart(2, "0");
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const n0 = (x) => (x == null || x === "" || Number.isNaN(+x) ? "–" : Math.round(+x).toLocaleString("en-US"));
export const n2 = (x) => (x == null || x === "" || Number.isNaN(+x) ? "–" : (+x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const cap = (s) => String(s ?? "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export const isNum = (v) => v !== null && v !== "" && v !== undefined && Number.isFinite(+v);
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const validPeriod = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || "");
