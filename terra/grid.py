"""Target UTM grid and true-ground pixel area."""
from dataclasses import dataclass, asdict
import numpy as np
from affine import Affine
from pyproj import CRS, Proj, Transformer


@dataclass(frozen=True)
class Grid:
    epsg: int
    x0: float
    y0: float  # top-left corner
    width: int
    height: int
    res: float = 10.0

    @property
    def transform(self):
        return Affine(self.res, 0, self.x0, 0, -self.res, self.y0)

    @property
    def bounds(self):
        return (self.x0, self.y0 - self.height * self.res, self.x0 + self.width * self.res, self.y0)

    def bounds_lonlat(self):
        t = Transformer.from_crs(self.epsg, 4326, always_xy=True)
        return t.transform_bounds(*self.bounds)

    def pixel_area_ha(self):
        """Ground area of one pixel, removing the UTM areal scale factor at the grid centre."""
        lon0, lat0, lon1, lat1 = self.bounds_lonlat()
        k = Proj(CRS.from_epsg(self.epsg)).get_factors((lon0 + lon1) / 2, (lat0 + lat1) / 2).areal_scale
        return float(self.res * self.res / k / 1e4)

    def to_dict(self):
        return asdict(self)


def utm_epsg(lon, lat):
    return (32600 if lat >= 0 else 32700) + int((lon + 180) // 6) + 1


def make_grid(lon, lat, km, res=10.0):
    epsg = utm_epsg(lon, lat)
    x, y = Transformer.from_crs(4326, epsg, always_xy=True).transform(lon, lat)
    n = int(round(km * 1000 / res))
    x0 = np.floor((x - n * res / 2) / res) * res
    y0 = np.ceil((y + n * res / 2) / res) * res
    return Grid(epsg, float(x0), float(y0), n, n, res)
