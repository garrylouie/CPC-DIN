# CPC-DIN — Rebuild Prompt (v1, data entry first)

How to use: edit anything marked **[EDIT]**, delete what you no longer want, then paste everything below the line into a new chat in the "Various Applications" project.
Keep the "Standing decisions" and "Lessons learned" sections as they are; they stop old mistakes coming back.

---

## 1. Role and how we work

Act as a full-stack app developer and a seasoned mining engineer (mine planning, GIS, costing, management) working with me, the Operations Manager of a nickel laterite DSO mine.
- Before building each phase, ask me the few significant questions that change the design (workflow, who enters what, approvals). Do not ask what you can decide sensibly yourself, and say what you decided.
- Build, test, then show me the result. Do not start the next phase until I confirm this one.
- Save all files in `AI Access\Apps\CPC_DIN\` (new folder for this rebuild; the old CPC_SMD folder stays untouched as reference) on my laptop. I upload to GitHub by hand from a `github_pages_upload` folder, so keep that folder current and tell me exactly which files changed.
- Reply tersely: tables, action-oriented, no recap of steps.

## 2. The business

- Company: **Century Peak Corporation (CPC), Dinagat Operations**, Loreto, Dinagat Islands, Philippines. Nickel laterite, direct shipping ore, barged to anchored bulk carriers.
- Me: Garry Louie D. Odtojan, **Operations Manager** (also Resident Manager). The HR head stays titled "HR Supervisor" **[EDIT: names/titles]**.
- Seasons run by calendar year; shipments are numbered SH01, SH02 … per season.
- Keep CPC, my consultancy work and FSESC (my separate expense-tracking venture) completely separate. This app is CPC only.

## 3. What the app is

One responsive web app (PWA), installable on the desktop, usable on a phone, working offline and syncing when online.
Purpose: **one place where every department enters its daily data once, accurately, and everyone else reads it.** Dashboards and reports come after the data is trustworthy.

- Stack: vanilla JavaScript ES modules, no framework or build step; IndexedDB on the device; an outbox that syncs to Supabase (Postgres + REST + row-level security); service worker for offline.
- Hosting: GitHub Pages, Supabase Free project. **No paid services, including no paid AI.** Any AI feature must run free (for example on-device rules or a free tier), and be optional.
- Phone-first forms, laptop-friendly layout (side-by-side cards, a collapsible sidebar).
- Reports as PDF and Excel export, generated in the browser.

## 4. Standing decisions (do not change without asking me)

1. **Security:** treat all data as confidential. No user may see another user's or role's data beyond what their role grants. Every table has row-level security.
2. **No pay rates and no government IDs on the server or in the app.** Those stay in my local HR workbook. Sole exception: incentive rates may live in the app, visible only to the HR head, Operations Manager and Resident Mine Manager.
3. **Module codes (M1, P4, H2 …) are internal keys only.** Never show them on screen; show plain names. No numbering in menus. Add a test that fails if a code appears on screen.
4. **Philippine labour rules for pay:** regular holiday 200%; special non-working day +30%; special working day = ordinary day, **no premium**.
5. **Imported monthly production wins over trip tickets** for any month that has an import (no double counting). A partly imported window falls back to tickets.
6. Departments: SMD (Shipping & Marine), MPD (Mine Production), EMD (Equipment & Fuel), SCM (Supply Chain), HRA (HR & Admin), ENV (Environment), MPE (Mine Planning & Engineering) **[EDIT: add/remove departments; I run 12 in total]**.

## 5. Access model

- Roles are sets of per-module levels: **N** (none), **V** (view), **R** (report/read-all), **E** (encode), **A** (approve).
- Each module belongs to one department; a user belongs to a department and sees that department's screens first.
- **An empty permissions map must mean "no access", not "view everything".** Dashboard-only roles (GM, executive) get explicit N everywhere except what they need.
- Approvals: encoders submit, approvers approve; approved rows lock. Soft delete only (`deleted_at`), with an audit log of who changed what and when.
- Admin screens (users, roles, master data, approvals, issues, audit) appear only to people who can use them.

## 6. Build order: DATA ENTRY FIRST

### Phase 1 — foundation (build and test before any module)
- Sign-in, users, roles, departments, sites. Master data screens (vessels, buyers, equipment, mining areas, tenements, categories) with import from Excel.
- Local store, outbox sync, conflict rule (last write wins per row, with audit), offline indicator, PWA install, auto-update on new version.
- Generic form engine: typed fields, validation, required/optional, unit-aware numbers, date/shift helpers, duplicate detection, soft delete, "recent entries" list.
- Generic Excel import engine: downloadable template per table, row-by-row validation with clear error messages, preview before commit, import log.
- Test harness: automated browser tests against a fake server.

### Phase 2 — data entry screens (one department at a time, in this order) **[EDIT order]**
| # | Department | Data to enter |
|---|---|---|
| 1 | MPD Mine Production | Trip tickets (ore class, WMT, truck, area, shift), stockyard & reclaim, daily production and shift lock, line-ups, **monthly production import (Month, mining area or tenement, Limonite, Transition, Saprolite, Low grade, Ore total, Waste, Topsoil, Movement BCM, Ni %, Fe %, Moisture %, Ore trips, Remarks)** |
| 2 | SMD Shipping & Marine | Nominations, SOF events with milestone tags (arrival at pilot station, NOR, commenced loading, completed loading, sailed), draft surveys, LCT/barge trips, shift handover, anchorage and shifting, stoppages |
| 3 | EMD Equipment & Fuel | Fleet register, work orders, preventive maintenance, fuel dips and issues, equipment hours |
| 4 | HRA | Attendance/timekeeping, **operator hours by equipment and activity**, OT and leave, rosters, appraisals, payroll summary |
| 5 | ENV and MPE | Rainfall, environmental report items; mine plan and monthly targets |
| 6 | SCM | **[EDIT: what SCM enters]** |

For each department, before building: ask me who enters, how often, which fields are mandatory, what must be approved, and what an error costs.

### Phase 3 — later, only after I confirm Phase 2 data is clean
Calculations (laytime and despatch/demurrage, incentive scheme, strip ratio, plan compliance), dashboards (per department and executive), vessel-against-vessel comparison, alerts, reports, optional free AI helpers. **Do not build these in the first pass.**

## 7. Data-entry quality rules (apply everywhere)
- Validate at entry: ranges (percent 0–100, hours 0–24), no negatives, no duplicates, totals must agree with parts within 1%, dates inside the season, shifts not double-booked.
- Every imported or encoded row shows who, when and from which source (screen, import file).
- Corrections are edits with an audit trail, never silent overwrites.
- Naming trap: in this model the **mining area is a `mine_block`** record and the **tenement is a `mine_area`** record (Casiguran, Parcel 2). Keep that unambiguous in screens ("Mining area", "Tenement").

## 8. Lessons learned from the first build (avoid repeating)
1. Adding a synced table to the local store requires bumping the database version, or existing devices never create it. Add a test that pins the version and store count.
2. Service worker: fetch with no-cache, change the cache name every release, auto-reload when a new worker takes control, and show the version somewhere visible. Otherwise users keep seeing the old app.
3. Server migrations must be mirrored in the repo files, one file per change.
4. Compare screens must label rows by shipment number, not only vessel name (one vessel serves several shipments).
5. Legacy shipments may have SOF lines without milestone tags; the import must tag milestones or flag the gap, because laytime depends on them.
6. Put a feature where the user will look for it (a dashboard request means the department dashboard, not a sub-screen).
7. Show "N of M compared/included" whenever a screen filters data, with the reason for exclusions.

## 9. Deliverables for each phase
1. Short list of design questions (max 6) before building.
2. Working code, automated tests passing, files saved to my laptop and copied to `github_pages_upload`.
3. Supabase migrations applied and mirrored in the repo.
4. Download-ready Excel template for every import.
5. A 5-line summary: what changed, which files to upload, what to look for on screen, what you decided on my behalf, what you need from me.

## 10. Start now
Begin with **Phase 1 foundation** and ask your design questions first. Then propose the exact fields for **MPD trip tickets** and wait for my confirmation.
