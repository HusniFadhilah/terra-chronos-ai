"""End-to-end analysis of an arbitrary AOI (used by the API and notebooks)."""
import numpy as np

from . import change, infer, s2
from .config import CLASSES
from .grid import make_grid


def analyse(lon, lat, km, year_a, year_b, window=("06-01", "10-31"), max_scenes=8, threshold=0.6):
    grid = make_grid(lon, lat, km)
    models, t = infer.load_ensemble(), infer.temperature()
    ha = grid.pixel_area_ha()
    results, prov = [], {}
    for year in (year_a, year_b):
        img, count, p = s2.composite(grid, f"{year}-{window[0]}", f"{year}-{window[1]}", max_scenes=max_scenes)
        results.append(infer.classify(models, img, count, t))
        prov[year] = p
    a, b = results
    mask = change.change_mask(a["cls"], b["cls"], a["conf"], b["conf"], threshold)
    matrix = change.transition_matrix(a["cls"], b["cls"], ha)
    stats = change.summarise(change.areas_ha(a["cls"], ha), change.areas_ha(b["cls"], ha), matrix, abs(year_b - year_a))
    return dict(grid=grid, maps={year_a: a, year_b: b}, change_mask=mask,
                statistics=dict(classes=[c[3] for c in CLASSES], per_class=stats, transition_matrix_ha=matrix,
                                candidate_change_ha=float(np.sum(mask) * ha), pixel_ground_area_ha=ha,
                                threshold=threshold),
                provenance=dict(grid=grid.to_dict(), observations=prov, temperature=t))
