"""Unit tests for change events, thermal statistics and observation quality (synthetic arrays only)."""
import numpy as np
from rasterio.transform import from_origin

from terra import events, qc, thermal


class Grid:
    width = height = 20
    transform = from_origin(0, 200, 10, 10)


def series(before, after, at, T=8):
    lab = np.full((T, 20, 20), before, np.uint8)
    lab[at:] = after
    return lab


def test_step_fit_finds_the_change_year_and_ignores_stable_pixels():
    lab = series(0, 4, 3)
    lab[:, :, 10:] = 0                      # right half never changes
    conf = np.ones_like(lab, np.float32)
    frm, to, at, fit, _ = events.step_fit(lab, conf)
    assert (frm[0, 0], to[0, 0], at[0, 0]) == (0, 4, 3)
    assert fit[0, 0] == 1.0
    assert frm[0, 15] == -1


def test_step_fit_rejects_flicker_and_low_confidence():
    lab = np.zeros((8, 20, 20), np.uint8)
    lab[1::2] = 4
    assert (events.step_fit(lab, np.ones_like(lab, np.float32))[0] == -1).all()
    lab = series(0, 4, 4)
    assert (events.step_fit(lab, np.full(lab.shape, 0.3, np.float32))[0] == -1).all()


def test_events_group_connected_pixels_and_apply_minimum_area():
    lab = np.zeros((8, 20, 20), np.uint8)
    lab[4:, 0:10, 0:10] = 4                 # 100 pixels = 1 ha
    lab[4:, 15:17, 15:17] = 4               # 4 pixels, below 0.5 ha
    out, info = events.events(lab, np.ones_like(lab, np.float32), list(range(2019, 2027)), Grid(), 0.01,
                              [str(i) for i in range(9)])
    assert len(out) == 1 and info["pixels_with_step"] == 104
    e = out[0]
    assert (e["id"], e["from_id"], e["to_id"], e["last_before"], e["first_after"], e["years_after"]) == (1, 0, 4, 2022, 2023, 4)
    assert abs(e["area_ha"] - 1.0) < 1e-6
    assert e["geometry"].area == 100 * 100


def test_celsius_conversion_and_clear_mask():
    dn = np.array([[0, 44000], [44000, 44000]], np.uint16)
    assert abs(thermal.to_celsius(np.array([44000]))[0] - (44000 * 0.00341802 + 149.0 - 273.15)) < 1e-4
    qa = np.zeros((2, 2), np.uint16)
    qa[1, 1] = 1 << 3                       # cloud
    ok = thermal.clear_mask(qa, dn)
    assert not ok[0, 0] and not ok[1, 1]    # fill value and (dilated) cloud


def test_scene_stats_suhi_is_built_minus_vegetation():
    cls = np.zeros((100, 100), np.uint8)
    cls[:, 50:] = 4
    lst = np.where(cls == 4, 35.0, 30.0).astype(np.float32)
    s = thermal.scene_stats(lst, cls)
    assert abs(s["suhi"] - 5.0) < 1e-4 and abs(s["clear_fraction"] - 1.0) < 1e-9
    lst[:, 50:] = np.nan                    # built-up hidden by cloud -> no SUHI
    assert thermal.scene_stats(lst, cls)["suhi"] is None


def test_shift_pixels_recovers_a_known_offset():
    rng = np.random.default_rng(1)
    ref = rng.random((256, 256)).astype(np.float32)
    dy, dx = qc.shift_pixels(ref, np.roll(ref, (3, -2), (0, 1)))
    assert abs(dy - 3) < 0.2 and abs(dx + 2) < 0.2


def test_quality_score_penalises_cloud_and_haze():
    good = dict(clear_pct=100.0, haze_excess=0.0, brightness_ratio=1.0, shift_m=0.0, season_offset_days=0)
    assert qc.factors(good)[1] == 100.0
    assert qc.factors({**good, "clear_pct": 20.0})[1] < 25
    assert qc.factors({**good, "haze_excess": 0.05})[1] < 100


def test_offset_is_only_removed_when_pixels_still_carry_it():
    from terra import s2
    valid = np.ones((100, 100), bool)
    with_offset = np.random.default_rng(0).integers(1150, 3000, (100, 100)).astype(np.uint16)
    assert s2.offset_present(with_offset, valid, 1000)
    assert not s2.offset_present(with_offset - 1000, valid, 1000)
