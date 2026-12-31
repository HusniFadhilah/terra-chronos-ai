"""Spectral indices. Input: surface reflectance (0-1) keyed by Earth Search band names."""
import numpy as np

# name -> (formula text, required bands (Sentinel-2), function)
def _nd(a, b):
    return (a - b) / np.where(np.abs(a + b) < 1e-6, 1e-6, a + b)

INDICES = {
    "NDVI": ("(NIR-Red)/(NIR+Red)", ("B08", "B04"), lambda b: _nd(b["nir"], b["red"])),
    "EVI": ("2.5(NIR-Red)/(NIR+6Red-7.5Blue+1)", ("B08", "B04", "B02"),
            lambda b: 2.5 * (b["nir"] - b["red"]) / (b["nir"] + 6 * b["red"] - 7.5 * b["blue"] + 1)),
    "SAVI": ("1.5(NIR-Red)/(NIR+Red+0.5)", ("B08", "B04"),
             lambda b: 1.5 * (b["nir"] - b["red"]) / (b["nir"] + b["red"] + 0.5)),
    "MSAVI": ("(2NIR+1-sqrt((2NIR+1)^2-8(NIR-Red)))/2", ("B08", "B04"),
              lambda b: (2 * b["nir"] + 1 - np.sqrt(np.maximum((2 * b["nir"] + 1) ** 2 - 8 * (b["nir"] - b["red"]), 0))) / 2),
    "NDBI": ("(SWIR1-NIR)/(SWIR1+NIR)", ("B11", "B08"), lambda b: _nd(b["swir16"], b["nir"])),
    "UI": ("(SWIR2-NIR)/(SWIR2+NIR)", ("B12", "B08"), lambda b: _nd(b["swir22"], b["nir"])),
    "BSI": ("((SWIR1+Red)-(NIR+Blue))/((SWIR1+Red)+(NIR+Blue))", ("B11", "B04", "B08", "B02"),
            lambda b: _nd(b["swir16"] + b["red"], b["nir"] + b["blue"])),
    "NDWI": ("(Green-NIR)/(Green+NIR)", ("B03", "B08"), lambda b: _nd(b["green"], b["nir"])),
    "MNDWI": ("(Green-SWIR1)/(Green+SWIR1)", ("B03", "B11"), lambda b: _nd(b["green"], b["swir16"])),
    "NDMI": ("(NIR-SWIR1)/(NIR+SWIR1)", ("B8A", "B11"), lambda b: _nd(b["nir08"], b["swir16"])),
    "NBR": ("(NIR-SWIR2)/(NIR+SWIR2); dNBR = NBR_before - NBR_after", ("B8A", "B12"),
            lambda b: _nd(b["nir08"], b["swir22"])),
}


def compute(name, img):
    """img: [8,H,W] reflectance*1e4 in config.BAND_NAMES order."""
    from .config import BAND_NAMES
    bands = {n: img[i].astype("float32") / 1e4 for i, n in enumerate(BAND_NAMES)}
    return INDICES[name][2](bands).astype("float32")
