"""Write change events (GeoJSON, GPKG) for every case study."""
import json, sys, pathlib
import numpy as np
import rasterio
import geopandas as gpd
from shapely.geometry import mapping, shape
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, events as ev
from terra.grid import make_grid

NAMES = [c[3] for c in config.CLASSES]
TH, MIN_HA = 0.6, 0.5


def main():
    for cid, c in config.CASES.items():
        g = make_grid(c["lon"], c["lat"], c["km"])
        dl = pathlib.Path("web/public/downloads") / cid
        read = lambda n: rasterio.open(dl / n).read(1)
        labels = np.stack([read(f"landcover_{y}.tif") for y in config.YEARS])
        conf = np.stack([read(f"confidence_{y}.tif") for y in config.YEARS]).astype("float32") / 255
        found, info = ev.events(labels, conf, config.YEARS, g, g.pixel_area_ha(), NAMES, MIN_HA, TH)
        gdf = gpd.GeoDataFrame(found, geometry="geometry", crs=f"EPSG:{g.epsg}").to_crs(4326)
        gdf["geometry"] = gdf.geometry.set_precision(1e-6)
        gdf.to_file(dl / "change_events.gpkg", driver="GPKG")
        feats = [dict(type="Feature", properties={k: v for k, v in r.items() if k != "geometry"},
                      geometry=mapping(r["geometry"])) for r in gdf.to_dict("records")]
        for f in feats:
            x0, y0, x1, y1 = shape(f["geometry"]).bounds
            f["properties"]["bbox"] = [round(float(v), 6) for v in (x0, y0, x1, y1)]
        payload = dict(type="FeatureCollection", features=feats,
                       method=dict(years=config.YEARS, confidence_threshold=TH, min_area_ha=MIN_HA,
                                   min_years_each_side=ev.MIN_SIDE, min_fit=ev.MIN_FIT, connectivity=8,
                                   **info, total_events=len(feats),
                                   total_area_ha=round(sum(f["properties"]["area_ha"] for f in feats), 1)))
        text = json.dumps(payload, separators=(",", ":"))
        (dl / "change_events.geojson").write_text(text)
        (pathlib.Path("web/public/data") / cid / "events.json").write_text(text)
        print(cid, payload["method"]["total_events"], payload["method"]["total_area_ha"], len(text) // 1024, "KB")


if __name__ == "__main__":
    main()
