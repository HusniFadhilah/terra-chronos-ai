"""Web-ready layers (EPSG:3857) and research exports (UTM)."""
import json, math, pathlib
import numpy as np
import rasterio
import rasterio.shutil
from PIL import Image
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling
from rasterio.features import shapes

from .config import CLASSES


def web_grid(grid):
    """North-up EPSG:3857 grid covering the UTM grid, ~10 m on the ground."""
    lon0, lat0, lon1, lat1 = grid.bounds_lonlat()
    t = Transformer.from_crs(4326, 3857, always_xy=True)
    x0, y0 = t.transform(lon0, lat0)
    x1, y1 = t.transform(lon1, lat1)
    res = grid.res / math.cos(math.radians((lat0 + lat1) / 2))
    w, h = int(math.ceil((x1 - x0) / res)), int(math.ceil((y1 - y0) / res))
    return dict(x0=x0, y0=y1, res=res, width=w, height=h,
                corners=[[lon0, lat1], [lon1, lat1], [lon1, lat0], [lon0, lat0]])


def warp(arr, grid, wg, resampling=Resampling.nearest, nodata=0, factor=1):
    """arr [H,W] on the UTM grid -> 3857 grid (factor>1 = coarser output pixels).

    GDAL rewrites source values equal to `nodata` (0 becomes 1), so masks and class codes need a nodata they never use.
    """
    dst = np.full((wg["height"] // factor, wg["width"] // factor), nodata, arr.dtype)
    reproject(arr, dst, src_transform=grid.transform, src_crs=f"EPSG:{grid.epsg}",
              dst_transform=from_origin(wg["x0"], wg["y0"], wg["res"] * factor, wg["res"] * factor),
              dst_crs="EPSG:3857", resampling=resampling, src_nodata=None, dst_nodata=nodata, init_dest_nodata=True)
    return dst


def q8(a):
    return np.clip(np.round(a * 255), 0, 255).astype("uint8")


def save_year(folder, year, grid, wg, img, count, res):
    """<year>_rgb.webp, <year>_map.png (R=class, G=confidence, B=disagreement), <year>_b{1,2,3}.png (20 m)."""
    folder.mkdir(parents=True, exist_ok=True)
    inside = warp(np.ones((grid.height, grid.width), "uint8"), grid, wg)
    # fixed stretch for every year so colours are comparable over time
    rgb = [warp(np.clip((img[i].astype("float32") / 1e4 / 0.25) ** (1 / 1.4) * 255, 0, 255).astype("uint8"),
                grid, wg, Resampling.nearest) for i in (2, 1, 0)]
    Image.fromarray(np.dstack(rgb + [inside * 255]), "RGBA").save(folder / f"{year}_rgb.webp", quality=88, method=4)
    cls = warp(res["cls"], grid, wg, nodata=255)
    Image.fromarray(np.dstack([cls, warp(q8(res["conf"]), grid, wg), warp(q8(res["disagreement"]), grid, wg)]),
                    "RGB").save(folder / f"{year}_map.png", optimize=True)
    # spectra: reflectance 0..0.6 in 8 bit on a 20 m grid (display / inspection only)
    q = lambda a: warp(q8(a.astype("float32") / 1e4 / 0.6), grid, wg, factor=2)
    for k, idx in enumerate([(0, 1, 2), (3, 4, 5), (6, 7, None)], 1):
        chans = [q(img[i]) if i is not None else warp(count, grid, wg, factor=2) for i in idx]
        Image.fromarray(np.dstack(chans), "RGB").save(folder / f"{year}_b{k}.png", optimize=True)


def write_tif(path, arr, grid, nodata=None, colormap=False):
    profile = dict(driver="COG", height=grid.height, width=grid.width, count=1, dtype=arr.dtype,
                   crs=f"EPSG:{grid.epsg}", transform=grid.transform, compress="deflate")
    if nodata is not None:
        profile["nodata"] = nodata
    mem = dict(profile, driver="GTiff")
    with rasterio.io.MemoryFile() as mf:
        with mf.open(**mem) as ds:
            ds.write(arr, 1)
            if colormap:
                ds.write_colormap(1, {c[0]: tuple(int(c[2][i:i + 2], 16) for i in (1, 3, 5)) + (255,) for c in CLASSES})
            rasterio.shutil.copy(ds, path, driver="COG", compress="deflate")


def change_polygons(a, b, mask, grid, pixel_ha, min_ha=0.5):
    """Vectorise from-to transitions (>= min_ha) as a GeoDataFrame in lon/lat."""
    import geopandas as gpd
    from shapely.geometry import shape
    code = np.where(mask, a.astype("int16") * 16 + b, -1).astype("int16")
    rows = []
    for geom, v in shapes(code, mask=mask, transform=grid.transform):
        g = shape(geom)
        ha = g.area / (grid.res ** 2) * pixel_ha
        if ha >= min_ha:
            f, t = int(v) // 16, int(v) % 16
            rows.append(dict(from_id=f, from_class=CLASSES[f][3], to_id=t, to_class=CLASSES[t][3],
                             area_ha=round(ha, 3), status="candidate - needs verification", geometry=g))
    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs=f"EPSG:{grid.epsg}") if rows else \
        gpd.GeoDataFrame(columns=["from_id", "from_class", "to_id", "to_class", "area_ha", "status", "geometry"],
                         geometry="geometry", crs=f"EPSG:{grid.epsg}")
    return gdf.to_crs(4326)
