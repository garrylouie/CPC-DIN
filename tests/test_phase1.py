"""Phase 1: sign-in, master data, trip-ticket entry with its rules, monthly production import, offline then sync.
Supabase is replaced by an in-memory stand-in (page.route), so these tests never touch the real server."""
from __future__ import annotations
import functools, http.server, json, re, threading, time
from pathlib import Path
from urllib.parse import urlparse, parse_qs
import openpyxl, pytest

pw = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parent.parent
CHROME = "/usr/bin/google-chrome" if Path("/usr/bin/google-chrome").exists() else None
SB = "https://ssopqtkvsqkndzgfhgnw.supabase.co"
UNIQ = {"trip_ticket": ["ticket_no"], "equipment_unit": ["unit_no"], "mining_area": ["code"], "stock_pile": ["pile_no"], "ticket_booklet": ["booklet_no"], "tenement": ["name"]}


class Fake:
    def __init__(self): self.t, self.n, self.members, self.online = {}, 0, ["u1"], True
    def stamp(self): self.n += 1; return f"2026-12-02T03:00:{self.n // 1000000:02d}.{self.n % 1000000:06d}+00:00"
    def handle(self, route):
        req = route.request; u = urlparse(req.url); p = u.path
        if not self.online: return route.abort()
        J = lambda b, s=200: route.fulfill(status=s, content_type="application/json", body=json.dumps(b), headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if req.method == "OPTIONS": return J({})
        if p.endswith("/auth/v1/token"): return J({"access_token": "tok", "refresh_token": "ref", "expires_in": 3600, "user": {"id": "u1", "email": "me@cpc.test"}})
        if p.endswith("/rpc/claim_admin"): return J("taken")
        if p.endswith("/rest/v1/app_user"): return J([{"role": "admin"}])
        m = re.match(r".*/rest/v1/(\w+)$", p)
        if not m: return J({}, 404)
        t = m.group(1); rows = self.t.setdefault(t, {})
        if req.method == "POST":
            body = json.loads(req.post_data); body = body if isinstance(body, list) else [body]
            for r in body:
                for k in UNIQ.get(t, []):
                    if not r.get("deleted_at") and any(o["id"] != r["id"] and not o.get("deleted_at") and str(o.get(k)).lower() == str(r.get(k)).lower() for o in rows.values()):
                        return J({"message": f"duplicate key value violates unique constraint ux_{t}", "details": f"{k}={r.get(k)}"}, 409)
            for r in body:
                old = rows.get(r["id"])
                if old and r["edited_at"] < old["edited_at"]: continue
                rows[r["id"]] = {**(old or {}), **r, "updated_at": self.stamp()}
            return J([], 201)
        q = parse_qs(u.query); out = sorted(rows.values(), key=lambda r: r["updated_at"])
        g = q.get("updated_at", [""])[0]
        if g.startswith("gt."): out = [r for r in out if r["updated_at"] > g[3:].replace(" ", "+")]
        return J(out[: int(q.get("limit", ["1000"])[0])])


@pytest.fixture(scope="module")
def site():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT / "mobile"))
    h.log_message = lambda *a, **k: None
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h); threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_port}"; s.shutdown()


@pytest.fixture()
def env(site):
    fake = Fake()
    with pw.sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME); ctx = b.new_context(viewport={"width": 1100, "height": 900}, accept_downloads=True)
        errors = []; page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e))); page.on("console", lambda m: errors.append("C:" + m.text) if m.type == "error" and "409" not in m.text else None)
        ctx.route(f"{SB}/**", fake.handle)
        page.goto(site + "/index.html"); page.wait_for_selector("input[type=email]")
        yield page, fake, errors, site, ctx
        b.close()


def sign_in(page):
    page.fill("input[type=email]", "me@cpc.test"); page.fill("input[type=password]", "secret1"); page.click("text=Sign in >> nth=1") if page.locator("text=Sign in").count() > 1 else page.click("button:has-text('Sign in')")
    page.wait_for_selector("nav")


def tab(page, name): page.click(f"nav button:has-text('{name}')"); page.wait_for_timeout(150)


def save(page, **kw):
    """fill the open form: kw field label -> value"""
    for label, v in kw.items():
        f = page.locator(f".sheet .fld:has(> span:text-is('{label}'))", has=page.locator("input, select")).first
        if f.locator("select").count(): f.locator("select").select_option(label=v)
        else: f.locator("input").fill(str(v))


def seed(page):
    page.evaluate("""async () => { const D = await import('./js/db.js');
      const mk = (t, f) => D.save(t, f);
      const ten = await mk('tenement', { name: 'Casiguran', active: true });
      const ma = await mk('mining_area', { code: 'CAS-01', tenement_id: ten.id, ore_class: 'limonite', active: true });
      await mk('equipment_unit', { unit_no: 'DT-01', equip_type: 'dump_truck', truck_class: '30t', active: true });
      await mk('equipment_unit', { unit_no: 'EX-01', equip_type: 'excavator', active: true });
      await mk('stock_pile', { pile_no: 'P-1', yard: 'Yard A', state: 'building', active: true });
      await mk('truck_factor', { truck_class: '30t', material: 'ore', wmt: 28.5, bcm: 14, active: true });
      await mk('ticket_booklet', { booklet_no: 'B-001', series_from: 1, series_to: 50 }); }""")


def test_signin_and_ticket_rules(env):
    page, fake, errors, site, ctx = env
    sign_in(page); seed(page)
    tab(page, "Tickets"); page.click("[data-new]"); page.wait_for_selector(".sheet")
    page.click(".sheet button:has-text('Save') >> nth=-1")               # empty form: the required fields are named
    assert "Required" in page.inner_text(".sheet")
    save(page, **{"Ticket no.": 7, "Truck": "DT-01", "Loader / excavator": "EX-01", "From mining area": "CAS-01", "To stock pile": "P-1"})
    page.click(".sheet button:has-text('Save') >> nth=-1"); page.wait_for_selector(".toast")
    row = page.inner_text("#main table tbody tr")
    assert "28.5" in row and "7" in row, row                           # WMT came from the truck factor
    got = page.evaluate("async () => { const D = await import('./js/db.js'); const r = D.live('trip_ticket')[0]; return { b: !!r.booklet_id, oc: r.ore_class, st: r.ticket_state }; }")
    assert got == {"b": True, "oc": "limonite", "st": "loaded"}, got       # booklet and ore class worked out
    # the same ticket number again is refused
    page.click("[data-new]"); save(page, **{"Ticket no.": 7, "Truck": "DT-01", "To stock pile": "P-1"}); page.click(".sheet button:has-text('Save') >> nth=-1")
    assert "Already exists" in page.inner_text(".sheet"), page.inner_text(".sheet")
    assert page.locator(".sheet .fld:has(> span:text-is('Truck')) option:text-is('EX-01')").count() == 0       # an excavator is never offered as a truck
    save(page, **{"Ticket no.": 99, "Booklet": "B-001"}); page.click(".sheet button:has-text('Save') >> nth=-1")
    assert "Outside booklet B-001" in page.inner_text(".sheet"), page.inner_text(".sheet")
    page.click(".sheet .x"); 
    time.sleep(0.5); page.evaluate("async () => (await import('./js/sync.js')).run()"); page.wait_for_timeout(600)
    assert len(fake.t["trip_ticket"]) == 1 and next(iter(fake.t["trip_ticket"].values()))["wmt"] == 28.5
    assert not errors, errors


def test_monthly_production_import_and_offline_sync(env, tmp_path):
    page, fake, errors, site, ctx = env
    sign_in(page); seed(page)
    tab(page, "Production"); page.click("button:has-text('Excel')")
    with page.expect_download() as d: page.click("button:has-text('Download template')")
    f = tmp_path / "t.xlsx"; d.value.save_as(f)
    wb = openpyxl.load_workbook(f); ws = wb["Data"]
    head = [c.value for c in ws[1]]; assert "Month (YYYY-MM)" in head and ws.max_row >= 13, head           # twelve months of 2026 prefilled
    col = {h: i + 1 for i, h in enumerate(head)}
    ws.cell(2, col["Limonite (WMT)"], 30000); ws.cell(2, col["Saprolite (WMT)"], 12000); ws.cell(2, col["Waste (WMT)"], 90000); ws.cell(2, col["Ni %"], 1.05)
    ws.cell(2, col["Mining area"], "CAS-01")
    ws.cell(3, col["Limonite (WMT)"], 1000); ws.cell(3, col["Ore total (WMT)"], 5000)                     # disagrees with its classes
    ws.cell(4, col["Waste (WMT)"], 7000); ws.cell(4, col["Ni %"], 140)                                     # impossible percent
    wb.save(f)
    page.set_input_files(".sheet input[type=file]", str(f)); page.wait_for_selector(".sheet button:has-text('Import 1 row')")
    txt = page.inner_text(".sheet"); assert "2 with problems" in txt and "Does not match the classes" in txt and "at most 100" in txt, txt
    page.click(".sheet button:has-text('Import 1 row')"); page.wait_for_timeout(300)
    r = page.evaluate("async () => (await import('./js/db.js')).live('mpd_production').map(r => [r.period, r.ore_wmt, r.waste_wmt])")
    assert r == [["2026-01", 42000, 90000]], r                                                            # ore total added up from the classes
    # offline: the entry is kept and shows as waiting; online again it goes up
    fake.online = False; ctx.set_offline(True)
    page.evaluate("async () => { const D = await import('./js/db.js'); await D.save('stock_pile', { pile_no: 'P-2', yard: 'Yard B', state: 'building', active: true }); }")
    page.wait_for_timeout(2500); assert "waiting" in page.inner_text("header").lower() or "Offline" in page.inner_text("header"), page.inner_text("header")
    fake.online = True; ctx.set_offline(False); page.evaluate("async () => (await import('./js/sync.js')).run()"); page.wait_for_timeout(800)
    assert any(v["pile_no"] == "P-2" for v in fake.t["stock_pile"].values()) and "Synced" in page.inner_text("header")
    assert not errors, errors


def test_refused_row_is_flagged_and_other_device_data_arrives(env):
    page, fake, errors, site, ctx = env
    sign_in(page)
    fake.t["equipment_unit"] = {"srv1": {"id": "srv1", "unit_no": "DT-77", "equip_type": "dump_truck", "active": True, "edited_at": "2026-12-01T00:00:00+00:00", "updated_at": fake.stamp(), "deleted_at": None}}
    page.evaluate("async () => (await import('./js/sync.js')).run()"); page.wait_for_timeout(500)
    assert page.evaluate("async () => (await import('./js/db.js')).live('equipment_unit').map(r => r.unit_no)") == ["DT-77"]    # pulled from the server
    page.evaluate("async () => { const D = await import('./js/db.js'); await D.save('equipment_unit', { unit_no: 'DT-77', equip_type: 'dump_truck', active: true }); await D.save('equipment_unit', { unit_no: 'DT-78', equip_type: 'dump_truck', active: true }); }")
    page.evaluate("async () => (await import('./js/sync.js')).run()"); page.wait_for_timeout(600)
    assert "DT-78" in {v["unit_no"] for v in fake.t["equipment_unit"].values()}                                                 # the good row still went up
    tab(page, "More"); assert "refused" in page.inner_text("#main").lower() and "DT-77" in page.inner_text("#main"), page.inner_text("#main")
    assert not errors, errors
