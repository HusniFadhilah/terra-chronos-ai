import numpy as np
import pytest

from terra import change, config, indices, metrics, s2
from terra.grid import make_grid, utm_epsg


def test_utm_zone_hemisphere():
    assert utm_epsg(110.4, -7.0) == 32749 and utm_epsg(116.7, 1.0) == 32650


def test_pixel_area_close_to_nominal():
    g = make_grid(110.4, -7.0, 2)
    assert g.width == 200 and 0.0099 < g.pixel_area_ha() < 0.0101


def test_offset_removed_only_when_needed():
    class I:
        def __init__(self, **p): self.properties = p
    assert s2.dn_offset(I(**{"s2:processing_baseline": "05.00", "earthsearch:boa_offset_applied": True})) == 0
    assert s2.dn_offset(I(**{"s2:processing_baseline": "05.00"})) == 1000
    assert s2.dn_offset(I(**{"s2:processing_baseline": "03.01"})) == 0


def test_change_statistics():
    a = np.array([[0, 0], [3, 255]], "uint8"); b = np.array([[4, 0], [3, 4]], "uint8")
    conf = np.ones((2, 2))
    assert change.change_mask(a, b, conf, conf).sum() == 1
    m = change.transition_matrix(a, b, 2.0)
    assert m[0][4] == 2 and sum(map(sum, m)) == 6
    s = change.summarise(change.areas_ha(a, 2.0), change.areas_ha(b, 2.0), m, 2)
    assert s[0]["gross_loss_ha"] == 2 and s[0]["net_change_ha"] == -2


def test_persistence_rejects_one_year_flip():
    y = [np.array([0, 0], "uint8"), np.array([0, 0], "uint8"), np.array([4, 0], "uint8"), np.array([4, 4], "uint8")]
    conf = [np.ones(2)] * 4
    assert change.persistent_change(y, conf).tolist() == [True, False]


def test_metrics_perfect_and_ignore():
    ref = np.array([0, 1, 255], "uint8")
    s = metrics.summarise(metrics.confusion(ref, np.array([0, 1, 2], "uint8")))
    assert s["overall_accuracy"] == 1 and s["pixels"] == 2


def test_indices_formula():
    img = np.zeros((8, 1, 1), "uint16"); img[config.BAND_NAMES.index("nir")] = 5000; img[config.BAND_NAMES.index("red")] = 1000
    assert indices.compute("NDVI", img)[0, 0] == pytest.approx(2 / 3, abs=1e-5)


def test_training_areas_do_not_overlap_case_studies():
    def box(lon, lat, km):
        g = make_grid(lon, lat, km); return g.bounds_lonlat()
    cases = [box(c["lon"], c["lat"], c["km"]) for c in config.CASES.values()]
    for lon, lat in config.TRAIN.values():
        a = box(lon, lat, config.TRAIN_KM)
        for b in cases:
            assert a[2] < b[0] or b[2] < a[0] or a[3] < b[1] or b[3] < a[1]


def test_api_validation():
    from fastapi.testclient import TestClient
    from api.main import app
    c = TestClient(app)
    assert c.get("/health").json() == {"status": "ok"}
    assert c.post("/analyse", json={"lon": 110, "lat": -7, "year_a": 2020, "year_b": 2020}).status_code == 422
    assert c.get("/download/../etc").status_code == 404
