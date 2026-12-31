"""Land surface temperature (LST) from Landsat 8/9 Collection 2 Level-2 (USGS), via Planetary Computer.

LST is the radiometric temperature of the surface at the overpass (about 10:00 local time in Indonesia).
It is NOT near-surface air temperature. The thermal band is ~100 m native, delivered on a 30 m grid.
"""
import json, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from pystac_client import Client
from rasterio.enums import Resampling
from scipy.ndimage import binary_dilation

from .s2 import read

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/landsat-c2-l2"
SCALE, OFFSET = 0.00341802, 149.0          # ST_B10 DN -> Kelvin (USGS product guide)
BAD_BITS = 0b111111                        # QA_PIXEL bits 0-5: fill, dilated cloud, cirrus, cloud, shadow, snow
VEGETATION = (0, 1, 2, 3)                  # trees, shrub, grass, crop: the reference surface for SUHI
BUILT = 4


def token():
    for attempt in range(4):
        try:
            with urllib.request.urlopen(TOKEN, timeout=60) as r:
                return json.load(r)["token"]
        except Exception:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))


def search(grid, start, end, max_cloud=80):
    for attempt in range(4):
        try:
            items = Client.open(STAC).search(
                collections=["landsat-c2-l2"], bbox=grid.bounds_lonlat(), datetime=f"{start}/{end}",
                query={"platform": {"in": ["landsat-8", "landsat-9"]}, "eo:cloud_cover": {"lt": max_cloud}}).items()
            return sorted([i for i in items if "lwir11" in i.assets], key=lambda i: i.properties["datetime"])
        except Exception:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))


def to_celsius(dn):
    return dn.astype("float32") * SCALE + OFFSET - 273.15


def clear_mask(qa_pixel, dn):
    bad = (qa_pixel & BAD_BITS) > 0
    bad = binary_dilation(bad, iterations=2)      # thermal cloud edges bleed past the optical mask
    return ~bad & (dn > 0)


def load_scene(item, grid, sas):
    href = lambda a: f"{item.assets[a].href}?{sas}"
    dn = read(href("lwir11"), grid, Resampling.bilinear)
    qa = read(href("qa_pixel"), grid, Resampling.nearest)
    unc = read(href("qa"), grid, Resampling.nearest, dtype="int16") if "qa" in item.assets else None
    ok = clear_mask(qa, dn)
    lst = np.where(ok, to_celsius(dn), np.nan).astype("float32")
    sigma = float(np.median(unc[ok & (unc > 0)]) * 0.01) if unc is not None and (ok & (unc > 0)).any() else None
    return lst, sigma


def scene_stats(lst, cls, n_classes=9, min_cover=0.3):
    """Per-class mean LST and SUHI (built-up minus vegetation) for ONE acquisition."""
    ok = np.isfinite(lst)
    per = [float(lst[ok & (cls == k)].mean()) if (ok & (cls == k)).sum() >= 50 else None for k in range(n_classes)]
    veg, built = np.isin(cls, VEGETATION), cls == BUILT
    cover = lambda m: float((ok & m).sum() / m.sum()) if m.sum() else 0.0
    cv, cb = cover(veg), cover(built)
    ref = float(lst[ok & veg].mean()) if cv >= min_cover else None
    suhi = float(lst[ok & built].mean() - ref) if ref is not None and cb >= min_cover else None
    return dict(class_lst=per, vegetation_ref=ref, suhi=suhi, clear_fraction=float(ok.mean()),
                cover_vegetation=cv, cover_built=cb)


def year(grid, start, end, cls, sas, workers=8, unreadable=None):
    """All acquisitions of a window -> composites and statistics. cls: land cover on the same 30 m grid."""
    unreadable = [] if unreadable is None else unreadable
    items = search(grid, start, end)
    def safe(i):
        try:
            return load_scene(i, grid, sas)
        except Exception as e:                       # one unreadable asset must not drop the whole year
            print("skipped", i.id, type(e).__name__, flush=True)
            return None

    with ThreadPoolExecutor(workers) as ex:
        loaded = list(ex.map(safe, items))
    scenes, stack, anom = [], [], []
    for it, got in zip(items, loaded):
        if got is None:
            unreadable.append(it.id)
            continue
        lst, sigma = got
        st = scene_stats(lst, cls)
        if st["clear_fraction"] < 0.05:
            continue
        scenes.append(dict(id=it.id, datetime=it.properties["datetime"], platform=it.properties["platform"],
                           sigma_k=sigma, **st))
        stack.append(lst)
        if st["vegetation_ref"] is not None:
            anom.append(lst - st["vegetation_ref"])
    empty = np.full((grid.height, grid.width), np.nan, "float32")
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        med = np.nanmedian(np.stack(stack), axis=0) if stack else empty
        an = np.nanmedian(np.stack(anom), axis=0) if anom else empty
    count = np.isfinite(np.stack(stack)).sum(0) if stack else np.zeros(empty.shape, int)
    return med.astype("float32"), an.astype("float32"), count.astype("uint8"), scenes, len(items)
