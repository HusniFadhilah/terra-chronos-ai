"""Headless check of in-browser AOI analysis, Wayback search and measurement tools."""
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome",
                          args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport=dict(width=1360, height=850))
    errors = []
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto("http://127.0.0.1:3100/", wait_until="networkidle"); pg.wait_for_timeout(4000)

    tool = pg.locator("select[aria-label=tool]")
    for name in ("distance", "profile"):
        tool.select_option(name); pg.mouse.click(350, 400); pg.wait_for_timeout(500); pg.mouse.click(600, 600); pg.wait_for_timeout(4000)
        pg.screenshot(path=f"data/shots/{name}.png")
    tool.select_option("inspect")

    pg.get_by_role("button", name="Wayback", exact=True).click()
    pg.get_by_role("button", name="Cari rilis yang berubah").click(); pg.wait_for_timeout(45000)
    pg.screenshot(path="data/shots/wayback-search.png")

    pg.get_by_role("button", name="AOI bebas", exact=True).click()
    pg.get_by_placeholder("Alamat").fill("-6.98, 110.42"); pg.get_by_role("button", name="Cari", exact=True).click()
    pg.get_by_label("Sisi").select_option("2"); pg.get_by_label("Maks. citra/tahun").select_option("3")
    pg.get_by_role("button", name="Jalankan analisis AI").click()
    try:
        pg.wait_for_selector("text=Selesai. Lihat tab", timeout=240000); print("live analysis: done")
    except Exception:
        print("live analysis: NOT finished")
    pg.wait_for_timeout(4000); pg.screenshot(path="data/shots/live.png")
    print(pg.locator("pre").last.inner_text()[-1500:])
    b.close()
print("console errors:", len(errors)); print("\n".join(errors[:10]))
