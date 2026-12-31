import numpy as np
from terra import coast, radar, webexport
from terra.grid import make_grid


def land_from(row, shape=(80, 80)):
    w = np.zeros(shape, bool)
    w[:row] = True
    return w


def test_retreating_shoreline_is_measured():
    years = list(range(2019, 2027))
    mains = [coast.sea_and_mainland(land_from(20 + 2 * i))[1] for i in range(8)]   # 20 m landward per year
    pos = np.stack([coast.positions(m, [10, 40, 70]) for m in mains])
    for r in coast.rates(pos, years, 10.0):
        assert r["status"] == "retreat"
        assert r["rate_m_per_year"] == -20.0
        assert r["net_m"] == -120.0


def test_thin_jetty_does_not_move_the_shoreline():
    w = land_from(40)
    w[10:40, 39:41] = False                             # a 20 m wide jetty reaching into the sea
    sea, main = coast.sea_and_mainland(w)
    assert abs(coast.positions(main, [40])[0] - 40) <= 1          # not 10, the tip of the jetty


def test_water_behind_a_new_dike_is_not_counted_as_gained_land():
    before = land_from(40)
    after = land_from(40)
    after[20:28] = False                                # wide dike; water behind it stays water
    seas, waters = [], []
    for w in (before, before, after, after):
        seas.append(coast.sea_and_mainland(w)[0])
        waters.append(w)
    ch = coast.persistent_change(seas, waters)
    assert ch["enclosed"][34, 40] and not ch["gained"][34, 40]
    assert ch["gained"][24, 40]
    assert not ch["lost"].any()


def test_scene_agreement_with_optical_water_and_land():
    water = np.zeros((100, 100), bool)
    water[:50] = True
    db = np.where(water, -19.0, -8.0).astype("float32")
    db[:25] = -11.0                                     # rough water: half of it is missed
    assert radar.agreement(db, water, ~water) == (0.5, 0.0)


def test_frequency_and_categories():
    v = np.ones((4, 1, 4), bool)
    m = np.zeros((4, 1, 4), bool)
    m[:, 0, 0] = True                                   # always
    m[:2, 0, 1] = True                                  # half of the time
    v[:3, 0, 3] = False                                 # one valid look only
    dry = radar.frequency(m, v)
    wet = dry.copy()
    wet[0, 2] = 0.5
    assert np.isnan(dry[0, 3])
    assert list(radar.categories(dry, wet)[0]) == [1, 2, 3, 255]


def test_warping_a_mask_keeps_its_zeros():
    g = make_grid(110.4, -6.95, 2)
    mask = np.zeros((g.height, g.width), "uint8")
    mask[:20, :20] = 1
    out = webexport.warp(mask, g, webexport.web_grid(g), nodata=255)
    assert 0 < (out == 1).mean() < 0.05 and (out == 0).mean() > 0.9
