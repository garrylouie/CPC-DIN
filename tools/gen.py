"""Single source of truth for the data model. Emits db/migrations/001_foundation.sql and mobile/js/schema.js.
Field tuple: (name, type, label, opts). type: text num int date ts bool ref json sel. opts: req, ref, options, def, min, max."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
ORE = ["limonite", "transition", "saprolite", "lowgrade", "mixed"]
MAT = ["ore", "waste", "topsoil"]
T = {}
def table(name, title, fields, label, uniq=(), cols=(), group="Master data", where=None, order=None):
    T[name] = dict(title=title, fields=[dict(n=f[0], t=f[1], l=f[2], **f[3]) for f in fields], label=label, uniq=list(uniq), cols=list(cols), group=group, where=where, order=order)
R = dict(req=True)
table("tenement", "Tenements", [("name", "text", "Tenement", R), ("active", "bool", "Active", dict(d=True))], "name", ["name"], ["name", "active"])
table("mining_area", "Mining areas", [("tenement_id", "ref", "Tenement", dict(ref="tenement")), ("code", "text", "Mining area", R),
      ("ore_class", "sel", "Main ore class", dict(opts=ORE)), ("active", "bool", "Active", dict(d=True))], "code", ["code"], ["code", "tenement_id", "ore_class", "active"])
table("equipment_unit", "Equipment", [("unit_no", "text", "Unit no.", R),
      ("equip_type", "sel", "Type", dict(req=True, opts=["dump_truck", "excavator", "dozer", "grader", "loader", "other"])),
      ("truck_class", "text", "Truck class", {}), ("rated_payload_t", "num", "Rated payload (t)", dict(min=0)), ("active", "bool", "Active", dict(d=True))],
      "unit_no", ["unit_no"], ["unit_no", "equip_type", "truck_class", "rated_payload_t", "active"])
table("dump", "Dumps", [("name", "text", "Dump", R), ("kind", "sel", "Kind", dict(req=True, opts=["dump", "waste", "topsoil"], d="dump")), ("active", "bool", "Active", dict(d=True))],
      "name", ["name"], ["name", "kind", "active"])
table("stock_pile", "Stock piles", [("pile_no", "text", "Pile no.", R), ("yard", "text", "Yard", R), ("ore_class", "sel", "Ore class", dict(opts=ORE)),
      ("state", "sel", "State", dict(req=True, opts=["building", "closed", "sampled", "released"], d="building")), ("active", "bool", "Active", dict(d=True))],
      "pile_no", ["pile_no"], ["pile_no", "yard", "ore_class", "state", "active"])
table("truck_factor", "Truck factors", [("truck_class", "text", "Truck class", R), ("material", "sel", "Material", dict(req=True, opts=MAT, d="ore")),
      ("wmt", "num", "WMT per trip", dict(min=0)), ("bcm", "num", "BCM per trip", dict(min=0)), ("active", "bool", "Active", dict(d=True))],
      "truck_class", ["truck_class", "material"], ["truck_class", "material", "wmt", "bcm", "active"])
table("ticket_booklet", "Ticket booklets", [("booklet_no", "text", "Booklet no.", R), ("series_from", "int", "Series from", dict(req=True, min=1)),
      ("series_to", "int", "Series to", dict(req=True, min=1)), ("issued_to", "text", "Issued to", {}), ("date_issued", "date", "Date issued", {}),
      ("date_returned", "date", "Date returned", {})], "booklet_no", ["booklet_no"], ["booklet_no", "series_from", "series_to", "issued_to", "date_issued", "date_returned"], group="Tickets")
table("trip_ticket", "Trip tickets", [("ticket_no", "int", "Ticket no.", dict(req=True, min=1)), ("booklet_id", "ref", "Booklet", dict(ref="ticket_booklet")),
      ("prod_date", "date", "Date", R), ("shift", "sel", "Shift", dict(req=True, opts=["day", "night"], d="day")),
      ("truck_id", "ref", "Truck", dict(req=True, ref="equipment_unit", where={"equip_type": "dump_truck"})), ("driver", "text", "Driver", {}),
      ("loader_id", "ref", "Loader / excavator", dict(ref="equipment_unit", where={"equip_type": ["excavator", "loader"]})),
      ("material", "sel", "Material", dict(req=True, opts=MAT, d="ore")), ("block_id", "ref", "From mining area", dict(ref="mining_area")),
      ("ore_class", "sel", "Ore class", dict(opts=ORE)), ("dest_pile_id", "ref", "To stock pile", dict(ref="stock_pile")), ("dest_dump_id", "ref", "To dump", dict(ref="dump")),
      ("time_loaded", "ts", "Time loaded", {}), ("time_received", "ts", "Time received", {}),
      ("wmt", "num", "WMT", dict(min=0)), ("bcm", "num", "BCM", dict(min=0)),
      ("ticket_state", "sel", "Status", dict(req=True, opts=["loaded", "received", "void"], d="loaded")), ("void_reason", "text", "Void reason", {}), ("remarks", "text", "Remarks", {})],
      "ticket_no", ["ticket_no"], ["ticket_no", "prod_date", "shift", "truck_id", "material", "block_id", "wmt", "ticket_state"], group="Tickets")
table("mpd_production", "Monthly production", [("period", "text", "Month (YYYY-MM)", R), ("area_id", "ref", "Mining area", dict(ref="mining_area")),
      ("tenement_id", "ref", "Tenement", dict(ref="tenement")), ("limonite_wmt", "num", "Limonite (WMT)", dict(min=0)), ("transition_wmt", "num", "Transition (WMT)", dict(min=0)),
      ("saprolite_wmt", "num", "Saprolite (WMT)", dict(min=0)), ("lowgrade_wmt", "num", "Low grade (WMT)", dict(min=0)), ("ore_wmt", "num", "Ore total (WMT)", dict(min=0)),
      ("waste_wmt", "num", "Waste (WMT)", dict(min=0)), ("topsoil_wmt", "num", "Topsoil (WMT)", dict(min=0)), ("move_bcm", "num", "Movement (BCM)", dict(min=0)),
      ("ni_pct", "num", "Ni %", dict(min=0, max=100)), ("fe_pct", "num", "Fe %", dict(min=0, max=100)), ("moisture_pct", "num", "Moisture %", dict(min=0, max=100)),
      ("ore_trips", "int", "Ore trips", dict(min=0)), ("remarks", "text", "Remarks", {})],
      "period", ["period", "area_id", "tenement_id"], ["period", "area_id", "tenement_id", "ore_wmt", "waste_wmt", "move_bcm", "ni_pct"], group="Production")

SQLT = dict(text="text", num="double precision", int="integer", date="date", ts="timestamp", bool="boolean", ref="text", json="jsonb", sel="text")
def sql():
    o = ["-- CPC-DIN foundation. Generated by tools/gen.py: do not edit by hand.",
"""create table public.app_user (id uuid primary key references auth.users(id) on delete cascade, email text, full_name text, role text not null default 'admin', created_at timestamptz not null default now());
alter table public.app_user enable row level security;
create policy own_row on public.app_user for select to authenticated using (id = auth.uid());
create function public.is_member() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.app_user where id = auth.uid()) $$;
revoke all on function public.is_member() from public, anon; grant execute on function public.is_member() to authenticated;
create function public.claim_admin() returns text language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return 'no session'; end if;
  if exists (select 1 from public.app_user) then return 'taken'; end if;
  insert into public.app_user (id, email, role) select id, email, 'admin' from auth.users where id = auth.uid();
  return 'ok';
end $$;
revoke all on function public.claim_admin() from public, anon; grant execute on function public.claim_admin() to authenticated;
create function public.touch() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.edited_at < old.edited_at then return null; end if;      -- an older edit never overwrites a newer one
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.touch() from public, anon, authenticated;"""]
    for n, t in T.items():
        cols = []
        for f in t["fields"]:
            c = f'{f["n"]} {SQLT[f["t"]]}' + (" not null" if f.get("req") and f["t"] not in ("ref",) else "")
            if f["t"] == "bool": c += f' default {"true" if f.get("d") else "false"}'
            if f["t"] == "sel": c += f' check ({f["n"]} is null or {f["n"]} in ({", ".join(repr(x) for x in f["opts"])}))'
            if f.get("min") is not None: c += f' check ({f["n"]} is null or {f["n"]} >= {f["min"]})'
            if f.get("max") is not None: c += f' check ({f["n"]} is null or {f["n"]} <= {f["max"]})'
            cols.append(c)
        o.append(f'create table public.{n} (id text primary key, {", ".join(cols)}, created_by uuid default auth.uid(), created_at timestamptz not null default now(), edited_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz);')
        o.append(f'create index ix_{n}_upd on public.{n} (updated_at);')
        o.append(f'create trigger trg_{n}_touch before insert or update on public.{n} for each row execute function public.touch();')
        o.append(f'alter table public.{n} enable row level security;')
        for op, clause in (("select", "using (public.is_member())"), ("insert", "with check (public.is_member())"), ("update", "using (public.is_member()) with check (public.is_member())")):
            o.append(f'create policy {n}_{op} on public.{n} for {op} to authenticated {clause};')
        if t["uniq"]:
            o.append(f'create unique index ux_{n} on public.{n} ({", ".join("coalesce(%s::text, \'\')" % u for u in t["uniq"])}) where deleted_at is null;')
    return "\n".join(o) + "\n"
(ROOT / "db/migrations/001_foundation.sql").write_text(sql())
(ROOT / "mobile/js/schema.js").write_text("// Generated by tools/gen.py from one model: do not edit by hand.\nexport const SCHEMA = " + json.dumps(T, indent=1) + ";\n")
print(len(T), "tables")
