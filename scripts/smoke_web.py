"""Headless-browser check of the built web app. Serve web/out on :3100 first."""
import pathlib, sys
from playwright.sync_api import sync_playwright

shots = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "data/shots"); shots.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome",
                          args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport=dict(width=1360, height=850))
    errors = []
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto("http://127.0.0.1:3100/", wait_until="networkidle"); pg.wait_for_timeout(5000)
    pg.screenshot(path=shots / "map.png")
    for space, tools in (("Perubahan", ("Dua tanggal",)), ("Validasi", ("Akurasi",)), ("Hasil", ("Ekspor", "Data")), ("Jelajah", ("Wayback",))):
        pg.get_by_role("tab", name=space, exact=True).click()
        for name in tools:
            pg.get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(3000)
            pg.screenshot(path=shots / f"{name}.png")
    pg.get_by_role("button", name="Piksel", exact=True).click()
    pg.mouse.click(500, 500); pg.wait_for_timeout(3000); pg.screenshot(path=shots / "pixel.png")
    pg.get_by_role("button", name="Swipe", exact=True).click(); pg.wait_for_timeout(5000); pg.screenshot(path=shots / "swipe.png")
    pg.get_by_role("button", name="Swipe", exact=True).click()
    pg.get_by_role("button", name="3D", exact=True).click(); pg.wait_for_timeout(6000); pg.screenshot(path=shots / "3d.png")
    pg.set_viewport_size(dict(width=390, height=800)); pg.wait_for_timeout(2000); pg.screenshot(path=shots / "mobile.png")
    b.close()
print("console errors:", len(errors)); print("\n".join(errors[:20]))
