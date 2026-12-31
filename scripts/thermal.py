"""LST composites, SUHI and relationships for every case study and year."""
import json, sys, pathlib
import numpy as np
import rasterio
from PIL import Image
from rasterio.warp import reproject, Resampling
from scipy.stats import theilslopes, kendalltau, pearsonr
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, thermal, indices, webexport as we
from terra.grid import make_grid

# blue (cooler than vegetation) - white - red (hotter); fixed range so all years and areas compare
STOPS = [(-8, (33, 102, 172)), (-3, (146, 197, 222)), (0, (247, 247, 247)), (3, (244, 165, 130)), (8, (178, 24, 43))]


def colour(a):
    x = [s[0] for s in STOPS]
    rgb = [np.interp(np.nan_to_num(a), x, [s[1][c] for s in STOPS]) for c in range(3)]
    return np.dstack(rgb + [np.isfinite(a) * 255]).astype("uint8")


def resample(a, src, dst, method, dtype="float32", nodata=np.nan):
    out = np.full((dst.height, dst.width), nodata, dtype)
    reproject(a.astype(dtype), out, src_transform=src.transform, src_crs=f"EPSG:{src.epsg}",
              dst_transform=dst.transform, dst_crs=f"EPSG:{dst.epsg}", resampling=method,
              src_nodata=None, dst_nodata=nodata, init_dest_nodata=True)
    return out


def main(only):
    for cid, c in config.CASES.items():
        if only and cid not in only:
            continue
        g10, g30 = make_grid(c["lon"], c["lat"], c["km"]), make_grid(c["lon"], c["lat"], c["km"], res=30)
        wg = we.web_grid(g10)
        out_web, dl = pathlib.Path("web/public/data") / cid, pathlib.Path("web/public/downloads") / cid
        years = []
        for yr in config.YEARS:
            start, end = (f"{yr}-{d}" for d in c["window"])
            with rasterio.open(dl / f"landcover_{yr}.tif") as ds:
                lc = ds.read(1)
            cls = resample(lc, g10, g30, Resampling.mode, "uint8", 255)
            built_frac = resample((lc == thermal.BUILT).astype("float32"), g10, g30, Resampling.average)
            sas, bad = thermal.token(), []
            med, an, count, scenes, found = thermal.year(g30, start, end, cls, sas, unreadable=bad)
            suhi = [s["suhi"] for s in scenes if s["suhi"] is not None]
            img = np.load(f"data/{cid}_{yr}.npz")["img"]
            rel = {}
            for name in ("NDVI", "NDBI"):
                v = resample(indices.compute(name, img), g10, g30, Resampling.average)
                m = np.isfinite(med) & np.isfinite(v) & (cls != 6)     # water excluded from the correlation
                rel[f"r_{name.lower()}"] = float(pearsonr(v[m], med[m])[0]) if m.sum() > 500 else None
            bins = []
            for lo, hi in [(0, .2), (.2, .4), (.4, .6), (.6, .8), (.8, 1.01)]:
                m = np.isfinite(an) & (built_frac >= lo) & (built_frac < hi) & (cls != 6)
                bins.append(dict(lo=lo, hi=min(hi, 1.0), n=int(m.sum()), anomaly=float(an[m].mean()) if m.sum() > 100 else None))
            years.append(dict(
                year=yr, window=[start, end], unreadable=bad, scenes_found=found, scenes_used=len(scenes),
                suhi_median=float(np.median(suhi)) if suhi else None,
                suhi_q25=float(np.percentile(suhi, 25)) if suhi else None,
                suhi_q75=float(np.percentile(suhi, 75)) if suhi else None, suhi_scenes=len(suhi),
                lst_median=float(np.nanmedian(med)) if np.isfinite(med).any() else None,
                class_anomaly=[float(np.nanmean(an[cls == k])) if np.isfinite(an[cls == k]).sum() > 50 else None for k in range(9)],
                built_fraction_bins=bins, mean_clear_obs=float(count.mean()),
                sigma_k=float(np.median([s["sigma_k"] for s in scenes if s["sigma_k"]])) if scenes else None,
                **rel, scenes=scenes))
            Image.fromarray(colour(we.warp(an, g30, wg, nodata=np.nan))).save(
                out_web / f"{yr}_heat.webp", quality=88, method=4)
            we.write_tif(dl / f"lst_celsius_{yr}.tif", med, g30, nodata=np.nan)
            print(cid, yr, found, len(scenes), len(suhi), years[-1]["suhi_median"], flush=True)
        xs = [y["year"] for y in years if y["suhi_median"] is not None]
        ys = [y["suhi_median"] for y in years if y["suhi_median"] is not None]
        trend = None
        if len(xs) >= 6:
            slope, _, lo, hi = theilslopes(ys, xs)
            trend = dict(slope_c_per_year=float(slope), ci95=[float(lo), float(hi)], kendall_p=float(kendalltau(xs, ys).pvalue), n=len(xs))
        (out_web / "thermal.json").write_text(json.dumps(dict(
            source="USGS Landsat 8/9 Collection 2 Level-2 Surface Temperature (ST_B10), via Microsoft Planetary Computer",
            native_resolution_m=100, grid_m=30, colour_stops=STOPS, years=years, trend=trend,
            definition="SUHI = mean LST of built-up minus mean LST of vegetation, per acquisition; median across acquisitions"),
            allow_nan=False))


if __name__ == "__main__":
    main(sys.argv[1:])
