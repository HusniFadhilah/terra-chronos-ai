"""Study areas, band list and class taxonomy (single source of truth)."""

# 8 reflectance bands: Earth Search asset name -> (Sentinel-2 band, native metres)
BANDS = {
    "blue": ("B02", 10), "green": ("B03", 10), "red": ("B04", 10),
    "rededge1": ("B05", 20), "nir": ("B08", 10), "nir08": ("B8A", 20),
    "swir16": ("B11", 20), "swir22": ("B12", 20),
}
BAND_NAMES = list(BANDS)
GRID_M = 10  # analysis grid; 20 m bands are bilinearly resampled onto it

# id, WorldCover codes, colour (colour-blind aware), English, Indonesian
CLASSES = [
    (0, [10], "#117733", "Trees / forest", "Pohon / hutan"),
    (1, [20], "#999933", "Shrubland", "Semak belukar"),
    (2, [30], "#AADD77", "Grassland", "Padang rumput"),
    (3, [40], "#DDCC77", "Cropland", "Lahan pertanian"),
    (4, [50], "#CC3311", "Built-up", "Area terbangun"),
    (5, [60], "#B59A86", "Bare ground", "Lahan terbuka"),
    (6, [80], "#0077BB", "Water", "Air"),
    (7, [90], "#44BBCC", "Herbaceous wetland", "Lahan basah"),
    (8, [95], "#AA4499", "Mangrove", "Mangrove"),
]
N_CLASSES = len(CLASSES)

YEARS = list(range(2019, 2027))

# Case studies: NEVER used for training -> geographically independent test areas.
CASES = {
    "semarang": dict(name="Semarang", lon=110.415, lat=-6.990, km=12, window=("06-01", "10-31")),
    "ikn": dict(name="IKN Nusantara (Sepaku)", lon=116.705, lat=-0.975, km=12, window=("01-01", "12-31")),
    "dieng": dict(name="Dataran Tinggi Dieng", lon=109.905, lat=-7.215, km=12, window=("05-01", "10-31")),
    "demak": dict(name="Pesisir Demak (Sayung)", lon=110.515, lat=-6.905, km=12, window=("06-01", "10-31")),
    "jakarta": dict(name="Jakarta Utara-Pusat", lon=106.835, lat=-6.150, km=12, window=("05-01", "10-31")),
}

# Training areas (8 km), disjoint from the case studies.
TRAIN = {
    "yogyakarta": (110.370, -7.800), "surabaya": (112.750, -7.230), "sidoarjo": (112.800, -7.470),
    "karawang": (107.330, -6.200), "banjarmasin": (114.590, -3.330), "palembang": (104.750, -2.990),
    "pontianak": (109.330, -0.030), "makassar": (119.470, -5.110), "bali": (115.200, -8.610),
    "bogor": (106.950, -6.690), "lampung": (105.260, -5.110), "bandung": (107.600, -7.140),
    "bangka": (106.090, -2.150), "mahakam": (117.480, -0.620), "berau": (117.450, 2.050),
    "rawapening": (110.430, -7.290),
}
TRAIN_KM = 8
