"""Seasonal water-like surface frequency from Sentinel-1 for the lowland case studies."""
import json, sys, pathlib
import numpy as np
import rasterio
from PIL import Image
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, coast, radar, indices, webexport as we
from terra.grid import make_grid

LOWLAND = ("semarang", "demak", "jakarta")
COLOURS = {1: (33, 102, 172, 235), 2: (94, 201, 214, 220), 3: (240, 140, 30, 235)}


def newly_water(cid):
    """Area that looks water-like in a year but did not in the first year (removes runways and other fixed look-alikes)."""
    path = pathlib.Path("web/public/data") / cid / "water.json"
    d = json.loads(path.read_text())
    c = config.CASES[cid]
    px = make_grid(c["lon"], c["lat"], c["km"]).pixel_area_ha()

    def cat(yr):
        with rasterio.open(pathlib.Path("web/public/downloads") / cid / f"radar_water_{yr}.tif") as ds:
            return ds.read(1)
    first = cat(d["years"][0]["year"])
    domain = np.load(f"data/{cid}_{d['years'][0]['year']}_radar_domain.npy")
    for rec in d["years"]:
        now = cat(rec["year"])
        rec["new_since_first_ha"] = round(float((np.isin(now, (1, 2, 3)) & (first == 0) & domain).sum() * px), 1)
        rec["gone_since_first_ha"] = round(float((np.isin(first, (1, 2, 3)) & (now == 0) & domain).sum() * px), 1)
    path.write_text(json.dumps(d, allow_nan=False))


def main(only):
    for cid in only or LOWLAND:
        c = config.CASES[cid]
        g = make_grid(c["lon"], c["lat"], c["km"])
        wg, px = we.web_grid(g), g.pixel_area_ha()
        out_web, dl = pathlib.Path("web/public/data") / cid, pathlib.Path("web/public/downloads") / cid
        years = []
        # open sea as seen optically in the first two years: left out of the area figures (wind makes it erratic)
        seas = [coast.sea_and_mainland(indices.compute("MNDWI", np.load(f"data/{cid}_{y}.npz")["img"]) > 0)[0]
                for y in config.YEARS[:2]]
        land_domain = ~(seas[0] & seas[1])
        for yr in config.YEARS:
            img = np.load(f"data/{cid}_{yr}.npz")["img"]
            m = indices.compute("MNDWI", img)
            water_ref, land_ref = m > 0.1, m < -0.1
            sas, rec, freq = radar.token(), dict(year=yr), {}
            for name, (start, end) in dict(wet=(f"{yr - 1}-12-01", f"{yr}-03-31"),
                                           dry=(f"{yr}-06-01", f"{yr}-09-30")).items():
                masks, valids, used, skipped = radar.season(g, start, end, water_ref, land_ref, sas)
                freq[name] = radar.frequency(masks, valids) if masks else np.full(m.shape, np.nan, "float32")
                found = [u["water_found"] for u in used if u["water_found"] is not None]
                rec[name] = dict(window=[start, end], scenes=used, skipped=skipped,
                                 median_water_found=round(float(np.median(found)), 3) if found else None)
            cat = radar.categories(freq["dry"], freq["wet"])
            ha = lambda mask: round(float((mask & land_domain).sum() * px), 1)
            rec["area_ha"] = dict(permanent=ha(cat == 1), sometimes=ha(cat == 2), wet_season=ha(cat == 3),
                                  unknown=ha(cat == 255))
            years.append(rec)
            np.save(f"data/{cid}_{yr}_radar_domain.npy", land_domain) if yr == config.YEARS[0] else None
            web = we.warp(cat, g, wg, nodata=255)
            rgba = np.zeros((*web.shape, 4), "uint8")
            for k, col in COLOURS.items():
                rgba[web == k] = col
            Image.fromarray(rgba, "RGBA").save(out_web / f"{yr}_water.webp", lossless=True, method=4)
            we.write_tif(dl / f"radar_water_{yr}.tif", cat, g, nodata=255)
            print(cid, yr, {k: len(rec[k]["scenes"]) for k in ("wet", "dry")},
                  {k: len(rec[k]["skipped"]) for k in ("wet", "dry")}, rec["area_ha"], flush=True)
        (out_web / "water.json").write_text(json.dumps(dict(
            source="Copernicus Sentinel-1 IW GRD, radiometrically terrain corrected (Microsoft Planetary Computer), VV",
            method=f"5x5 median; water-like below a fixed {radar.THRESHOLD_DB} dB; frequency per season; wet = Dec-Mar, "
                   "dry = Jun-Sep; area figures exclude the open sea seen optically in the first two years",
            thresholds=dict(db=radar.THRESHOLD_DB, permanent=radar.PERMANENT, sometimes=radar.SOMETIMES,
                            wet_excess=radar.EXCESS),
            years=years), allow_nan=False))
        newly_water(cid)


if __name__ == "__main__":
    main(sys.argv[1:])
