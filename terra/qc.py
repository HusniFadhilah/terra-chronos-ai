"""Observation quality control for Sentinel-2 L2A scenes and annual composites.

The suitability score is a documented heuristic for ranking scenes of one season; it is not a validated
accuracy measure. Striping and BRDF effects are not assessed.
"""
import numpy as np
from rasterio.enums import Resampling

from .s2 import BAD_SCL, read

SCL_GROUPS = dict(nodata=(0,), saturated=(1,), shadow=(3,), cloud=(8, 9), cirrus=(10,), snow=(11,))


def shift_pixels(ref, img):
    """Sub-pixel (dy, dx) displacement of img relative to ref by phase correlation."""
    a, b = ref.astype("float64"), img.astype("float64")
    a, b = a - a.mean(), b - b.mean()
    win = np.outer(np.hanning(a.shape[0]), np.hanning(a.shape[1]))
    f = np.fft.fft2(b * win) * np.conj(np.fft.fft2(a * win))
    corr = np.real(np.fft.ifft2(f / np.maximum(np.abs(f), 1e-12)))
    peak = np.unravel_index(corr.argmax(), corr.shape)
    out = []
    for axis, (p, n) in enumerate(zip(peak, corr.shape)):
        at = lambda d: corr[tuple((q + d) % n if i == axis else q for i, q in enumerate(peak))]
        l, c, r = at(-1), at(0), at(1)
        den = l - 2 * c + r
        sub = 0.5 * (l - r) / den if den else 0.0
        v = p + sub
        out.append(float(v - n if v > n / 2 else v))
    return tuple(out)


def factors(m, season_half_days=75):
    """Each factor is 0..1; the score is their product times 100."""
    clip = lambda v: float(min(1.0, max(0.0, v)))
    f = dict(
        clear=clip(m["clear_pct"] / 100),
        haze=clip(1 - max(0.0, (m["haze_excess"] or 0) - 0.01) / 0.04),
        radiometry=clip(1 - max(0.0, abs((m["brightness_ratio"] or 1) - 1) - 0.10) / 0.40),
        geometry=clip(1 - max(0.0, (m["shift_m"] or 0) - 5) / 25),
        season=clip(1 - 0.3 * min(1.0, abs(m["season_offset_days"]) / season_half_days)),
    )
    return f, round(100 * float(np.prod(list(f.values()))), 1)


def scene(href, offset, grid, composite, window=512):
    """href: COG folder of one scene; composite: [8,H,W] annual median on `grid`."""
    small = (grid.height // 4, grid.width // 4)
    scl = read(f"{href}/SCL.tif", grid, Resampling.nearest, small, "uint8")
    blue, red = (read(f"{href}/{b}.tif", grid, Resampling.nearest, small).astype("int32") for b in ("B02", "B04"))
    m = {f"{k}_pct": round(float(100 * np.isin(scl, v).mean()), 2) for k, v in SCL_GROUPS.items()}
    clear = ~np.isin(scl, BAD_SCL) & (red > 0) & (blue > 0)
    m["clear_pct"] = round(float(100 * clear.mean()), 2)
    cb, cr = (composite[i, ::4, ::4][:small[0], :small[1]].astype("float32") / 1e4 for i in (0, 2))
    sb, sr = ((x - offset) / 1e4 for x in (blue, red))
    ok = clear & (cr > 0) & (cb > 0)
    if ok.sum() > 200:
        # haze-optimised transform: thin haze raises blue more than red
        m["haze_excess"] = round(float(np.median((sb[ok] - 0.5 * sr[ok]) - (cb[ok] - 0.5 * cr[ok]))), 4)
        m["brightness_ratio"] = round(float(np.median(sr[ok]) / max(np.median(cr[ok]), 1e-4)), 3)
    else:
        m["haze_excess"] = m["brightness_ratio"] = None
    r0, c0 = (grid.height - window) // 2, (grid.width - window) // 2
    crop = lambda a: a[r0:r0 + window, c0:c0 + window]
    full = crop(read(f"{href}/B04.tif", grid, Resampling.bilinear)).astype("float32")
    bad = crop(np.kron(np.isin(scl, BAD_SCL), np.ones((4, 4), bool))[:grid.height, :grid.width])
    ref = composite[2][r0:r0 + window, c0:c0 + window].astype("float32")
    if bad.mean() < 0.2:
        good = np.where(bad, ref + offset, full) - offset
        dy, dx = shift_pixels(ref, good)
        m["shift_m"] = round(float(np.hypot(dy, dx) * grid.res), 1)
    else:
        m["shift_m"] = None
    return m
