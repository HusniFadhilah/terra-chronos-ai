"""Browser check of the workspaces. Serve web/out on :3100 first. Usage: smoke_extension.py [shots_dir] [--no-webgl]"""
import json, pathlib, sys
from playwright.sync_api import sync_playwright

nogl = "--no-webgl" in sys.argv
shots = pathlib.Path(next((a for a in sys.argv[1:] if not a.startswith("-")), "data/shots")); shots.mkdir(parents=True, exist_ok=True)
args = ["--disable-webgl", "--disable-3d-apis"] if nogl else ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=args)
    ctx = b.new_context(viewport=dict(width=1360, height=850), accept_downloads=True,
                        geolocation=dict(latitude=-6.99, longitude=110.42, accuracy=8), permissions=["geolocation"])
    pg = ctx.new_page()
    errors = []
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto("http://127.0.0.1:3100/", wait_until="networkidle"); pg.wait_for_timeout(4000)
    btn = lambda n: pg.get_by_role("button", name=n, exact=True)
    space = lambda n: pg.get_by_role("tab", name=n, exact=True).click()
    shot = lambda n: (pg.wait_for_timeout(1500), pg.screenshot(path=shots / f"{n}{'_nogl' if nogl else ''}.png"))
    aside = lambda: pg.locator("aside").inner_text()

    space("Perubahan"); btn("Peristiwa").click(); pg.wait_for_timeout(2500)
    pg.locator("aside tbody tr").first.locator("button").click(); pg.wait_for_timeout(3000)
    btn("terkonfirmasi").click(); shot("events")
    assert "kandidat" in aside().lower() and "terkonfirmasi" in aside()

    space("Lingkungan"); pg.wait_for_timeout(2000)
    btn("Petakan").click(); shot("landscape")
    btn("Semua tahun").click(); pg.wait_for_selector("text=Inti ha", timeout=60000); shot("landscape_series")
    btn("Suhu").click(); btn("Peta anomali suhu").click(); shot("heat")
    assert "SUHI" in aside()

    btn("Pantai").click(); pg.wait_for_selector("text=Daratan hilang jadi laut", timeout=30000); pg.wait_for_timeout(3000); shot("coast")
    pg.locator("select[aria-label='Study area']").select_option("demak"); pg.wait_for_selector("text=Pantai Sayung terpecah", timeout=30000)
    pg.wait_for_timeout(5000); shot("coast_demak")
    pg.locator("aside tbody tr button").first.click(); pg.wait_for_timeout(4000); shot("coast_demak_transect")
    btn("Genangan").click(); pg.wait_for_selector("text=Citra radar yang dipakai", timeout=30000); pg.wait_for_timeout(5000); shot("water_demak")
    assert "bukan peta banjir" in aside()
    pg.locator("select[aria-label='Study area']").select_option("dieng"); pg.wait_for_timeout(4000)
    space("Lingkungan"); btn("Pantai").click(); pg.wait_for_selector("text=hanya untuk studi kasus pesisir", timeout=30000)
    pg.locator("select[aria-label='Study area']").select_option("semarang"); pg.wait_for_timeout(4000)

    space("Validasi"); pg.wait_for_timeout(1500)
    btn("Buat sampel baru").click()
    for _ in range(12):
        pg.locator("aside button", has_text="Terbangun").first.click(); pg.wait_for_timeout(100)
    shot("accuracy")
    btn("Mutu citra").click(); pg.wait_for_timeout(1500); pg.locator("aside tbody tr button").first.click(); shot("quality")

    btn("Lapangan").click(); btn("Pakai lokasi GPS").click(); pg.wait_for_timeout(1500)
    pg.locator("aside textarea").fill("uji <b>catatan</b>")
    png = shots / "_photo.png"
    pg.screenshot(path=png, clip=dict(x=0, y=0, width=300, height=200))
    pg.locator("aside input[capture]").set_input_files(str(png)); pg.wait_for_timeout(1000)
    btn("Simpan observasi").click(); pg.wait_for_timeout(1500); shot("field")
    assert "1 observasi" in aside()
    with pg.expect_download() as d:
        btn("Ekspor GeoJSON").click()
    g = json.loads(pathlib.Path(d.value.path()).read_text())
    assert g["features"][0]["properties"]["photo"].startswith("data:image/jpeg")
    pg.reload(wait_until="networkidle"); pg.wait_for_timeout(3000)
    space("Validasi"); btn("Lapangan").click(); pg.wait_for_timeout(1000)
    assert "1 observasi" in aside(), "observation did not persist"

    space("Hasil")
    with pg.expect_download(timeout=60000) as d:
        btn("Peta publikasi (PNG)").click()
    d.value.save_as(shots / f"publication{'_nogl' if nogl else ''}.png")
    with ctx.expect_page() as rp:
        btn("Buat laporan (cetak ke PDF)").click()
    rep = rp.value
    rep.wait_for_selector("text=21. Water-like surface", timeout=60000)
    rep.screenshot(path=shots / "report.png", full_page=True)

    pg.set_viewport_size(dict(width=390, height=800))
    space("Perubahan"); btn("Peristiwa").click(); pg.wait_for_timeout(2500); shot("mobile_events")
    space("Lingkungan"); shot("mobile_landscape")
    btn("Pantai").click(); pg.wait_for_timeout(2500); shot("mobile_coast")
    b.close()
print("console errors:", len(errors)); print("\n".join(errors[:20]))
