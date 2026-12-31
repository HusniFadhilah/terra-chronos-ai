"""Water-like surfaces from Sentinel-1 radar (Planetary Computer RTC gamma0, VV, 10 m).

Calm water reflects the radar away from the sensor and looks dark. So do other smooth surfaces (runways,
wide roads, bare wet fields), and floods between buildings usually stay bright. The result is a frequency of
water-LIKE surface per season, not a confirmed flood map.
"""
import json, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from scipy.ndimage import median_filter

from .s2 import GDAL_ENV

ENV = dict(GDAL_ENV, CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tiff")

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc"
THRESHOLD_DB = -15.0            # one fixed VV threshold, so that years and seasons are comparable
PERMANENT, SOMETIMES, EXCESS = 0.75, 0.2, 0.3


def retry(fn, tries=4):
    for attempt in range(tries):
        try:
            return fn()
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(3 * (attempt + 1))


def token():
    return retry(lambda: json.load(urllib.request.urlopen(TOKEN, timeout=60))["token"])


def search(grid, start, end):
    return retry(lambda: sorted(Client.open(STAC).search(
        collections=["sentinel-1-rtc"], bbox=grid.bounds_lonlat(), datetime=f"{start}/{end}").items(),
        key=lambda i: i.properties["datetime"]))


def read_vv(item, grid, sas):
    def go():
        with rasterio.Env(**ENV), rasterio.open(f"{item.assets['vv'].href}?{sas}") as src:
            with WarpedVRT(src, crs=f"EPSG:{grid.epsg}", transform=grid.transform, width=grid.width,
                           height=grid.height, resampling=Resampling.bilinear, src_nodata=src.nodata,
                           nodata=src.nodata) as vrt:
                a = vrt.read(1).astype("float32")
                a[(a == src.nodata) | (a <= 0)] = np.nan
                return a
    return retry(go)


def to_db(power, size=5):
    """Speckle reduction (median) in linear power, then decibels."""
    valid = np.isfinite(power)
    smooth = median_filter(np.where(valid, power, np.nanmedian(power) if valid.any() else 0), size)
    return np.where(valid, 10 * np.log10(np.maximum(smooth, 1e-6)), np.nan).astype("float32")


def agreement(db, water, land, thr=THRESHOLD_DB):
    """Quality of one scene: share of optical water found, and share of optical land that also looks like water."""
    w, l = db[water & np.isfinite(db)], db[land & np.isfinite(db)]
    if w.size < 500 or l.size < 500:
        return None, None
    return float((w < thr).mean()), float((l < thr).mean())


def frequency(masks, valids, min_obs=3):
    """Share of valid acquisitions in which each pixel looked like water; NaN with fewer than min_obs."""
    w = np.sum(masks, axis=0, dtype="float32")
    n = np.sum(valids, axis=0, dtype="float32")
    return np.where(n >= min_obs, w / np.maximum(n, 1), np.nan).astype("float32")


def categories(dry, wet):
    """0 land/rarely water, 1 permanent water, 2 sometimes water, 3 mainly in the wet season, 255 unknown."""
    out = np.full(dry.shape, 255, "uint8")
    ok = np.isfinite(dry) & np.isfinite(wet)
    both = (dry + wet) / 2
    out[ok] = 0
    out[ok & (both >= SOMETIMES)] = 2
    out[ok & (wet - dry >= EXCESS)] = 3
    out[ok & (dry >= PERMANENT) & (wet >= PERMANENT)] = 1
    return out


def season(grid, start, end, water_ref, land_ref, sas, workers=12):
    """One boolean water mask per acquisition date (frames of the same pass are mosaicked)."""
    groups = {}
    for it in search(grid, start, end):
        key = (it.properties["datetime"][:10], it.properties.get("platform"), it.properties.get("sat:relative_orbit"))
        groups.setdefault(key, []).append(it)

    def load(entry):
        key, items = entry
        try:
            a = None
            for it in items:
                b = read_vv(it, grid, sas)
                a = b if a is None else np.where(np.isfinite(a), a, b)
        except Exception:
            return key, None, dict(date=key[0], reason="unreadable")
        cover = float(np.isfinite(a).mean())
        if cover < 0.5:
            return key, None, dict(date=key[0], reason="covers less than half of the area")
        db = to_db(a)
        found, false_alarm = agreement(db, water_ref, land_ref)
        return key, (np.isfinite(db) & (db < THRESHOLD_DB), np.isfinite(db)), dict(
            date=key[0], platform=(key[1] or "").upper(), orbit=key[2], coverage=round(cover, 3),
            water_found=None if found is None else round(found, 3),
            land_as_water=None if false_alarm is None else round(false_alarm, 4), ids=[i.id for i in items])

    with ThreadPoolExecutor(workers) as ex:
        results = list(ex.map(load, sorted(groups.items())))
    used = [(m, meta) for _, m, meta in results if m is not None]
    skipped = [meta for _, m, meta in results if m is None]
    return [m[0] for m, _ in used], [m[1] for m, _ in used], [meta for _, meta in used], skipped
