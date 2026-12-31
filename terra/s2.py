"""Sentinel-2 L2A discovery, AOI-aware ranking and cloud-free median compositing."""
import time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from pystac_client import Client

from .config import BAND_NAMES

STAC_URL = "https://earth-search.aws.element84.com/v1"
COLLECTION = "sentinel-2-l2a"
# SCL: 0 nodata, 1 saturated, 3 cloud shadow, 8/9 cloud, 10 cirrus, 11 snow
BAD_SCL = (0, 1, 3, 8, 9, 10, 11)
GDAL_ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", AWS_NO_SIGN_REQUEST="YES",
                GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="1", GDAL_HTTP_TIMEOUT="60",
                GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
                CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif")


def search(grid, start, end, max_cloud=70):
    client = Client.open(STAC_URL)
    for attempt in range(4):
        try:
            items = list(client.search(collections=[COLLECTION], bbox=grid.bounds_lonlat(),
                                       datetime=f"{start}/{end}",
                                       query={"eo:cloud_cover": {"lt": max_cloud}}).items())
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))
    # one product per (datetime, tile): keep the newest processing baseline
    best = {}
    for it in items:
        key = (it.properties["datetime"][:10], it.properties.get("grid:code", it.id.split("_")[1]))
        if key not in best or str(it.properties.get("s2:processing_baseline", "")) > str(best[key].properties.get("s2:processing_baseline", "")):
            best[key] = it
    # some catalogue records only point at requester-pays JP2 originals; COGs are required
    need = ["scl", *BAND_NAMES]
    return [it for it in best.values()
            if all(a in it.assets and it.assets[a].href.startswith("https") and it.assets[a].href.endswith(".tif") for a in need)]


def read(href, grid, resampling=Resampling.bilinear, out_shape=None, dtype="uint16"):
    for attempt in range(4):
        try:
            with rasterio.Env(**GDAL_ENV), rasterio.open(href) as src:
                with WarpedVRT(src, crs=f"EPSG:{grid.epsg}", transform=grid.transform, width=grid.width,
                               height=grid.height, resampling=resampling, nodata=0) as vrt:
                    return vrt.read(1, out_shape=out_shape).astype(dtype)
        except rasterio.errors.RasterioIOError:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def dn_offset(item):
    """DN to subtract so reflectance = DN / 10000 for every processing baseline."""
    p = item.properties
    baseline = float(p.get("s2:processing_baseline") or 0)
    return 1000 if baseline >= 4 and not p.get("earthsearch:boa_offset_applied") else 0


def offset_present(dn, valid, off):
    """The catalogue flag `earthsearch:boa_offset_applied` is wrong for some items, so check the pixels.

    With the +`off` offset still in the data almost no valid pixel lies clearly below it."""
    v = dn[valid & (dn > 0)]
    return v.size == 0 or float(np.percentile(v, 1)) >= 0.9 * off


def rank(items, grid, workers=12):
    """Score each scene by the clear fraction INSIDE the AOI (from SCL), not the tile cloud %."""
    shape = (max(1, grid.height // 8), max(1, grid.width // 8))

    def score(it):
        scl = read(it.assets["scl"].href, grid, Resampling.nearest, shape, "uint8")
        covered = scl > 0
        clear = covered & ~np.isin(scl, BAD_SCL)
        return it, float(clear.mean()), float(covered.mean())

    with ThreadPoolExecutor(workers) as ex:
        scored = list(ex.map(score, items))
    return sorted(scored, key=lambda s: -s[1])


def composite(grid, start, end, max_scenes=10, max_cloud=70, workers=12):
    """Median of clear observations. Returns (uint16 [8,H,W] reflectance*1e4, clear count, provenance)."""
    items = search(grid, start, end, max_cloud)
    if not items:
        raise RuntimeError(f"No Sentinel-2 scene for {start}..{end}")
    ranked = rank(items, grid, workers)
    chosen = [s for s in ranked if s[1] > 0.02][:max_scenes]
    if not chosen:
        raise RuntimeError("No scene with clear pixels over the AOI")

    def load(entry):
        it = entry[0]
        scl = read(it.assets["scl"].href, grid, Resampling.nearest, dtype="uint8")
        arr = np.stack([read(it.assets[b].href, grid) for b in BAND_NAMES])
        valid = ~np.isin(scl, BAD_SCL) & (arr > 0).all(axis=0)
        off = dn_offset(it)
        if off and not offset_present(arr[BAND_NAMES.index("red")], valid, off):
            off = 0
        if off:
            arr = np.clip(arr.astype("int32") - off, 1, 65535).astype("uint16")
        return arr, valid, off

    with ThreadPoolExecutor(min(4, workers)) as ex:
        loaded = list(ex.map(load, chosen))
    stack = np.stack([a for a, _, _ in loaded])       # [T,B,H,W]
    valid = np.stack([v for _, v, _ in loaded])       # [T,H,W]
    count = valid.sum(axis=0).astype("uint8")
    out = np.zeros(stack.shape[1:], "uint16")
    for r0 in range(0, grid.height, 128):             # chunked to bound memory
        s = stack[:, :, r0:r0 + 128].astype("float32")
        s[~np.broadcast_to(valid[:, None, r0:r0 + 128], s.shape)] = np.nan
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            med = np.nanmedian(s, axis=0)
        out[:, r0:r0 + 128] = np.nan_to_num(np.round(med), nan=0).astype("uint16")
    prov = dict(
        stac_api=STAC_URL, collection=COLLECTION, window=[start, end], candidates=len(items),
        composite="per-pixel median of clear observations", masked_scl=list(BAD_SCL),
        resampling="20 m bands bilinear to 10 m; SCL nearest",
        scenes=[dict(id=it.id, datetime=it.properties["datetime"], platform=it.properties.get("platform"),
                     processing_baseline=it.properties.get("s2:processing_baseline"),
                     tile_cloud_pct=it.properties.get("eo:cloud_cover"), aoi_clear_fraction=round(c, 4),
                     dn_offset_removed=off, dn_offset_flagged=dn_offset(it), href=it.assets["red"].href.rsplit("/", 1)[0])
                for (it, c, _), (_, _, off) in zip(chosen, loaded)],
    )
    return out, count, prov
