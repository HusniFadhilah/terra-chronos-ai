"""Per-pixel features for the classical baselines."""
import numpy as np
from scipy.ndimage import uniform_filter

from . import indices

FEATURE_INDICES = ["NDVI", "NDWI", "MNDWI", "NDBI", "BSI"]


def pixel_features(img):
    """img [8,H,W] uint16 -> [F,H,W] float32 (bands, indices, 5x5 context mean/std)."""
    refl = img.astype("float32") / 1e4
    idx = np.stack([indices.compute(n, img) for n in FEATURE_INDICES])
    ctx = []
    for a in (refl[4], idx[0]):
        m = uniform_filter(a, 5)
        ctx += [m, np.sqrt(np.maximum(uniform_filter(a * a, 5) - m * m, 0))]
    return np.concatenate([refl, idx, np.stack(ctx)]).astype("float32")
