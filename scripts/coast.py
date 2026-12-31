"""Shoreline change for the north-coast case studies, from the yearly Sentinel-2 composites."""
import json, sys, pathlib
import numpy as np
import geopandas as gpd
import rasterio
from PIL import Image
from rasterio.features import shapes
from shapely.geometry import shape, box, LineString
from shapely.ops import unary_union, linemerge
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, coast, indices, webexport as we
from terra.grid import make_grid

COASTAL = ("semarang", "demak", "jakarta")
STEP = 10   # one transect every 100 m
COLOURS = dict(lost=(225, 60, 50, 235), gained=(60, 190, 110, 235), enclosed=(232, 180, 40, 235), opened=(180, 90, 200, 235))
NOTES = {
    "demak": dict(id="Pantai Sayung terpecah oleh tambak tergenang, jalur permukiman, dan tanggul laut baru. Satu garis "
                     "pantai kurang bermakna di sini; lebih andalkan luas daratan hilang dan bertambah.",
                  en="The Sayung coast is broken up by flooded ponds, village strips and a new sea embankment. A single "
                     "shoreline means little here; rely on the lost and gained areas."),
}


def shoreline(sea, grid):
    """Sea/land boundary as lines, without the study-area frame."""
    polys = [shape(g) for g, _ in shapes(sea.astype("uint8"), mask=sea, transform=grid.transform)]
    if not polys:
        return None
    frame = box(*grid.bounds).exterior.buffer(grid.res * 1.5)
    line = unary_union(polys).boundary.difference(frame)
    line = linemerge(line) if line.geom_type == "MultiLineString" else line
    parts = [p.simplify(grid.res) for p in getattr(line, "geoms", [line]) if p.length >= 300]
    return unary_union(parts) if parts else None


def main(only):
    for cid in only or COASTAL:
        c = config.CASES[cid]
        g = make_grid(c["lon"], c["lat"], c["km"])
        wg, px = we.web_grid(g), g.pixel_area_ha()
        out_web, dl = pathlib.Path("web/public/data") / cid, pathlib.Path("web/public/downloads") / cid
        seas, mains, waters, lines = [], [], [], []
        for yr in config.YEARS:
            img = np.load(f"data/{cid}_{yr}.npz")["img"]
            water = indices.compute("MNDWI", img) > 0
            sea, main_land = coast.sea_and_mainland(water)
            seas.append(sea); mains.append(main_land); waters.append(water)
            geom = shoreline(sea, g)
            if geom is not None:
                lines.append(dict(year=yr, geometry=geom))
        cols = list(range(STEP // 2, g.width, STEP))
        pos = np.stack([coast.positions(m, cols) for m in mains])
        res = g.res * float(np.sqrt(px / (g.res ** 2 / 1e4)))       # ground metres per pixel
        stats = coast.rates(pos, config.YEARS, res)
        with rasterio.open(dl / f"landcover_{config.YEARS[-1]}.tif") as ds:
            latest = ds.read(1)
        hard = np.isin(latest, (4, 5))            # built-up or bare: dikes, reclamation, construction
        tr = []
        for j, (col, s) in enumerate(zip(cols, stats)):
            if s is None:
                continue
            x = g.x0 + (col + 0.5) * g.res
            rows = pos[:, j]
            lo, hi = max(rows.min() - 30, 0), min(rows.max() + 30, g.height)
            ln = gpd.GeoSeries([LineString([(x, g.y0 - lo * g.res), (x, g.y0 - hi * g.res)])], crs=g.epsg).to_crs(4326)[0]
            r_end = int(rows[-1])
            engineered = s["status"] == "advance" and bool(hard[r_end:r_end + 5, col].mean() >= 0.5)
            tr.append(dict(engineered=engineered, id=len(tr) + 1, line=[[round(a, 6), round(b, 6)] for a, b in ln.coords],
                           seaward_m=[round(float((rows[0] - r) * res), 1) for r in rows], **s))
        ch = coast.persistent_change(seas, waters)
        warped = {k: we.warp(v.astype("uint8"), g, wg, nodata=255) == 1 for k, v in ch.items()}
        rgba = np.zeros((*warped["lost"].shape, 4), "uint8")
        for k, colour in COLOURS.items():
            rgba[warped[k]] = colour
        Image.fromarray(rgba, "RGBA").save(out_web / "coast_change.webp", lossless=True, method=4)
        fc = gpd.GeoDataFrame(lines, geometry="geometry", crs=g.epsg).to_crs(4326) if lines else None
        geo = json.loads(fc.to_json(drop_id=True)) if fc is not None else dict(type="FeatureCollection", features=[])
        (dl / "shorelines.geojson").write_text(json.dumps(geo))
        net = [t["net_m"] for t in tr if not t["engineered"]]
        summary = dict(transects=len(tr), retreat=sum(t["status"] == "retreat" for t in tr),
                       advance=sum(t["status"] == "advance" for t in tr),
                       advance_engineered=sum(t["engineered"] for t in tr), stable=sum(t["status"] == "stable" for t in tr),
                       median_net_m=float(np.median(net)) if net else None,
                       **{f"{k}_ha": round(float(v.sum() * px), 1) for k, v in ch.items()},
                       gained_built_bare_ha=round(float((ch["gained"] & hard).sum() * px), 1),
                       gained_vegetated_ha=round(float((ch["gained"] & np.isin(latest, (0, 1, 2, 3, 7, 8))).sum() * px), 1))
        (out_web / "coast.json").write_text(json.dumps(dict(
            years=config.YEARS, significant_m=coast.SIGNIFICANT_M, transect_spacing_m=STEP * 10,
            method="MNDWI > 0 on yearly Sentinel-2 median composites; sea = water connected to the north edge; "
                   "position along north-south transects; net movement = median of last two minus first two years",
            summary=summary, note=NOTES.get(cid), transects=tr, shorelines=geo), allow_nan=False))
        print(cid, summary, flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
