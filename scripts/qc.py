"""Quality report for every scene used, and radiometric / geometric consistency of the annual composites."""
import datetime as dt
import json, sys, time, pathlib, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, qc
from terra.grid import make_grid


def sun_elevation(scene_id):
    url = f"https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/{scene_id}"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return round(float(json.load(r)["properties"]["view:sun_elevation"]), 1)
        except Exception:
            time.sleep(2 * (attempt + 1))
    return None


def main():
    for cid, c in config.CASES.items():
        g = make_grid(c["lon"], c["lat"], c["km"])
        comps = {y: np.load(f"data/{cid}_{y}.npz")["img"] for y in config.YEARS}
        years = []
        for y in config.YEARS:
            prov = json.loads(pathlib.Path(f"data/{cid}_{y}.json").read_text())
            start, end = (dt.date.fromisoformat(f"{y}-{d}") for d in c["window"])
            mid, half = start + (end - start) / 2, (end - start).days / 2

            def one(s):
                m = qc.scene(s["href"], s["dn_offset_removed"], g, comps[y])
                m["season_offset_days"] = (dt.date.fromisoformat(s["datetime"][:10]) - mid).days
                f, score = qc.factors(m, half)
                return dict(id=s["id"], datetime=s["datetime"], platform=s["platform"],
                            processing_baseline=s["processing_baseline"], sun_elevation=sun_elevation(s["id"]),
                            **m, factors={k: round(v, 3) for k, v in f.items()}, score=score)

            with ThreadPoolExecutor(8) as ex:
                scenes = list(ex.map(one, prov["scenes"]))
            years.append(dict(year=y, candidates=prov["candidates"], scenes=scenes))
            print(cid, y, len(scenes), flush=True)
        # pseudo-invariant pixels: confidently built-up in every year
        dl = pathlib.Path("web/public/downloads") / cid
        stable = np.ones((g.height, g.width), bool)
        for y in config.YEARS:
            stable &= rasterio.open(dl / f"landcover_{y}.tif").read(1) == 4
            stable &= rasterio.open(dl / f"confidence_{y}.tif").read(1) >= int(0.8 * 255)
        ref = 2021
        med = lambda y, b: float(np.median(comps[y][b][stable]) / 1e4)
        r0, c0 = (g.height - 1024) // 2, (g.width - 1024) // 2
        for row in years:
            y = row["year"]
            row["pif"] = {n: round(med(y, b), 4) for n, b in (("red", 2), ("nir", 4), ("swir16", 6))}
            row["pif_ratio_to_ref"] = {n: round(med(y, b) / med(ref, b), 3) for n, b in (("red", 2), ("nir", 4), ("swir16", 6))}
            dy, dx = qc.shift_pixels(comps[ref][2][r0:r0 + 1024, c0:c0 + 1024], comps[y][2][r0:r0 + 1024, c0:c0 + 1024])
            row["shift_to_ref_m"] = round(float(np.hypot(dy, dx) * g.res), 1)
        pathlib.Path(f"web/public/data/{cid}/qc.json").write_text(json.dumps(dict(
            reference_year=ref, pif_pixels=int(stable.sum()), years=years,
            score="100 x clear x haze x radiometry x geometry x season (heuristic, see docs)",
            not_assessed=["striping", "BRDF / view angle", "adjacency effect"]), allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
