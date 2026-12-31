"""ESA WorldCover 2021 v200 (10 m, CC BY 4.0) - WEAK reference labels, not ground truth."""
import math
import numpy as np
from rasterio.enums import Resampling

from .config import CLASSES
from .s2 import read

ROOT = "https://esa-worldcover.s3.eu-central-1.amazonaws.com"
VERSIONS = {2020: "v100", 2021: "v200"}  # different algorithm versions


def tiles(grid):
    lon0, lat0, lon1, lat1 = grid.bounds_lonlat()
    out = []
    for lat in range(math.floor(lat0 / 3) * 3, math.floor(lat1 / 3) * 3 + 1, 3):
        for lon in range(math.floor(lon0 / 3) * 3, math.floor(lon1 / 3) * 3 + 1, 3):
            out.append(f"{'S' if lat < 0 else 'N'}{abs(lat):02d}{'W' if lon < 0 else 'E'}{abs(lon):03d}")
    return out


def labels(grid, year=2021):
    """Return class ids [H,W]; 255 = ignore."""
    codes = np.zeros((grid.height, grid.width), "uint8")
    for t in tiles(grid):
        a = read(f"{ROOT}/{VERSIONS[year]}/{year}/map/ESA_WorldCover_10m_{year}_{VERSIONS[year]}_{t}_Map.tif", grid, Resampling.nearest, dtype="uint8")
        codes = np.where(codes == 0, a, codes)
    out = np.full(codes.shape, 255, "uint8")
    for cid, wc, *_ in CLASSES:
        out[np.isin(codes, wc)] = cid
    return out
