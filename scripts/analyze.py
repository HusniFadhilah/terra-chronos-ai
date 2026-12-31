"""Run the ensemble on every case study and year; write web layers, statistics and exports."""
import hashlib, json, platform, sys, time, pathlib, zipfile
import numpy as np
import torch
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import terra
from terra import config, infer, change, webexport as we, indices
from terra.grid import make_grid

torch.set_num_threads(2)
WEB = pathlib.Path("web/public")
TH = 0.6

models, T = infer.load_ensemble(), infer.temperature()
checkpoints = {f"unet_{s}.pt": hashlib.sha256((infer.MODELS / f"unet_{s}.pt").read_bytes()).hexdigest() for s in infer.SEEDS}
summary = []
for cid, c in config.CASES.items():
    grid = make_grid(c["lon"], c["lat"], c["km"])
    wg, px = we.web_grid(grid), grid.pixel_area_ha()
    data_dir, dl = WEB / "data" / cid, WEB / "downloads" / cid
    dl.mkdir(parents=True, exist_ok=True)
    maps, confs, imgs, years, per_year, prov = [], [], [], [], [], {}
    for year in config.YEARS:
        f = pathlib.Path(f"data/{cid}_{year}.npz")
        if not f.exists():
            continue
        z = np.load(f)
        img, count = z["img"], z["count"]
        res = infer.classify(models, img, count, T)
        we.save_year(data_dir, year, grid, wg, img, count, res)
        p = json.loads(f.with_suffix(".json").read_text())
        prov[year] = p
        cls = res["cls"]
        per_year.append(dict(year=year, areas_ha=change.areas_ha(cls, px),
                             valid_pct=float(100 * (count > 0).mean()), mean_clear_obs=float(count.mean()),
                             mean_confidence=float(res["conf"].mean()),
                             low_confidence_pct=float(100 * (res["conf"] < TH).mean()),
                             indices={n: float(np.median(indices.compute(n, img))) for n in ("NDVI", "NDBI", "MNDWI")},
                             scenes=[dict(id=s["id"], datetime=s["datetime"], clear=s["aoi_clear_fraction"],
                                          cloud=s["tile_cloud_pct"], platform=s["platform"]) for s in p["scenes"]]))
        maps.append(cls); confs.append(res["conf"]); imgs.append(img); years.append(year)
        we.write_tif(dl / f"landcover_{year}.tif", cls, grid, nodata=255, colormap=True)
        we.write_tif(dl / f"confidence_{year}.tif", we.q8(res["conf"]), grid)
        print(cid, year, "done", flush=True)

    a, b = maps[0], maps[-1]
    raw = change.change_mask(a, b, confs[0], confs[-1], 0.0)
    conf_mask = change.change_mask(a, b, confs[0], confs[-1], TH)
    pers = change.persistent_change(maps, confs, TH)
    matrix = change.transition_matrix(a, b, px)
    stats = change.summarise(change.areas_ha(a, px), change.areas_ha(b, px), matrix, years[-1] - years[0])
    n_px = a.size
    change_info = dict(
        from_year=years[0], to_year=years[-1], threshold=TH,
        changed_ha_raw=float(raw.sum() * px), changed_ha_confident=float(conf_mask.sum() * px),
        changed_ha_persistent=float(pers.sum() * px),
        matrix_all=matrix, matrix_persistent=change.transition_matrix(a, b, px, pers), classes=stats)
    cva = change.cva_magnitude(imgs[0], imgs[-1]).astype("float32")
    we.write_tif(dl / "change_vector_magnitude.tif", cva, grid)
    we.write_tif(dl / "change_persistent.tif", np.where(pers, a * 16 + b, 255).astype("uint8"), grid, nodata=255)
    gdf = we.change_polygons(a, b, pers, grid, px)
    gdf.to_file(dl / "change_polygons.geojson", driver="GeoJSON")
    gdf.to_file(dl / "change_polygons.gpkg", driver="GPKG")
    gdf.to_parquet(dl / "change_polygons.parquet")
    shp = dl / "_shp"; shp.mkdir(exist_ok=True)
    if len(gdf):
        gdf.to_file(shp / "change_polygons.shp")
        with zipfile.ZipFile(dl / "change_polygons_shp.zip", "w", zipfile.ZIP_DEFLATED) as zf:
            for s in shp.iterdir():
                zf.write(s, s.name); s.unlink()
    shp.rmdir()

    manifest = dict(
        product="TERRA CHRONOS AI land cover", software=dict(terra=terra.__version__, python=platform.python_version(),
        torch=torch.__version__, numpy=np.__version__),
        analysis_time=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        aoi=dict(type="Polygon", coordinates=[wg["corners"] + [wg["corners"][0]]]),
        grid=grid.to_dict(), pixel_ground_area_ha=px, native_resolution_m={"B02,B03,B04,B08": 10, "B05,B8A,B11,B12": 20},
        model=dict(architecture="U-Net (w=24, 3 levels), 3-member deep ensemble", checkpoints_sha256=checkpoints,
                   temperature=T, training_labels="ESA WorldCover 2021 v200 (weak labels)",
                   training_areas=list(config.TRAIN), seeds=infer.SEEDS),
        change=dict(method="post-classification comparison + persistence filter", confidence_threshold=TH),
        observations=prov)
    (dl / "provenance.json").write_text(json.dumps(manifest, indent=1))
    lon0, lat0, lon1, lat1 = grid.bounds_lonlat()
    (dl / "stac_item.json").write_text(json.dumps(dict(
        type="Feature", stac_version="1.0.0", id=f"terra-chronos-{cid}", bbox=[lon0, lat0, lon1, lat1],
        geometry=manifest["aoi"], links=[],
        properties=dict(datetime=None, start_datetime=f"{years[0]}-01-01T00:00:00Z",
                        end_datetime=f"{years[-1]}-12-31T23:59:59Z", license="CC-BY-4.0"),
        assets={f"landcover_{y}": dict(href=f"landcover_{y}.tif", type="image/tiff; application=geotiff; profile=cloud-optimized") for y in years}), indent=1))
    import pandas as pd
    names = [x[3] for x in config.CLASSES]
    with pd.ExcelWriter(dl / "statistics.xlsx") as xw:
        pd.DataFrame([[p["year"], *p["areas_ha"]] for p in per_year], columns=["year", *names]).to_excel(xw, sheet_name="area_ha", index=False)
        pd.DataFrame(stats).assign(class_name=names).to_excel(xw, sheet_name="change", index=False)
        pd.DataFrame(matrix, index=names, columns=names).to_excel(xw, sheet_name="matrix_all")
        pd.DataFrame(change_info["matrix_persistent"], index=names, columns=names).to_excel(xw, sheet_name="matrix_persistent")
    meta = dict(id=cid, name=c["name"], center=[c["lon"], c["lat"]], km=c["km"], window=c["window"], years=years,
                grid=dict(width=wg["width"], height=wg["height"], res=wg["res"], corners=wg["corners"]),
                area_ha=float(n_px * px), pixel_ha_utm=px, per_year=per_year, change=change_info)
    (data_dir / "meta.json").write_text(json.dumps(meta))
    summary.append(dict(id=cid, name=c["name"], center=meta["center"], years=years,
                        changed_ha_persistent=change_info["changed_ha_persistent"]))
(WEB / "data" / "index.json").write_text(json.dumps(summary))
(WEB / "data" / "classes.json").write_text(json.dumps([dict(id=i, color=col, en=en, id_=idn) for i, _, col, en, idn in config.CLASSES]))
