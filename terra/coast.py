"""North-facing shoreline position from yearly water masks (optical composites).

The sea is the water connected to the northern edge of the study area; the mainland is the land connected to
the southern edge. Narrow dikes, channels and jetties are removed first. Shoreline position is measured along
north-south transects. The composites are medians over months, so tide is only partly averaged out.
"""
import numpy as np
from scipy import ndimage

SIGNIFICANT_M = 30.0            # three pixels: smaller movements are not distinguished from tide and noise
DISK = np.array([[0, 1, 1, 1, 0], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1], [0, 1, 1, 1, 0]], bool)


def _connected(mask, row):
    lab, _ = ndimage.label(mask, structure=np.ones((3, 3)))
    keep = np.unique(lab[row])
    return np.isin(lab, keep[keep > 0])


def sea_and_mainland(water, open_px=2):
    """water: bool [H,W]. Returns (sea, mainland) after removing structures thinner than about 2*open_px."""
    pad = 4
    w = np.pad(water, pad, mode="edge")
    sea = _connected(ndimage.binary_opening(w, iterations=1), 0)
    main = _connected(ndimage.binary_opening(~sea, structure=DISK, iterations=open_px // 2 or 1), -1)
    return sea[pad:-pad, pad:-pad], main[pad:-pad, pad:-pad]


def positions(mainland, columns):
    """Row of the first mainland pixel from the north in each column; NaN if none, or if it starts at the edge."""
    out = np.full(len(columns), np.nan)
    for i, c in enumerate(columns):
        rows = np.flatnonzero(mainland[:, c])
        if rows.size and rows[0] > 0:
            out[i] = rows[0]
    return out


def rates(pos_rows, years, res):
    """pos_rows [T, N] (row from north). Positive movement = shoreline advanced seaward."""
    seaward = -pos_rows * res
    out = []
    for j in range(pos_rows.shape[1]):
        y = seaward[:, j]
        if not np.isfinite(y).all():
            out.append(None)
            continue
        ends = np.median(y[-2:]) - np.median(y[:2])        # two-year medians damp single noisy composites
        slope, icept = np.polyfit(years, y, 1)
        ss = ((y - y.mean()) ** 2).sum()
        r2 = 1 - ((y - (slope * np.asarray(years) + icept)) ** 2).sum() / ss if ss > 0 else 0.0
        out.append(dict(net_m=round(float(ends), 1), rate_m_per_year=round(float(slope), 2), r2=round(float(r2), 3),
                        status="stable" if abs(ends) < SIGNIFICANT_M else ("advance" if ends > 0 else "retreat")))
    return out


def persistent_change(seas, waters):
    """Changes that hold in both of the first two and both of the last two years.

    lost:     dry land -> sea
    gained:   sea -> dry land
    enclosed: sea -> water cut off from the sea (behind a new dike or bar)
    opened:   water cut off from the sea (ponds) -> sea
    """
    def state(i, j):
        sea = seas[i] & seas[j]
        land = ~waters[i] & ~waters[j] & ~sea
        pond = waters[i] & waters[j] & ~seas[i] & ~seas[j]
        return sea, land, pond
    sea0, land0, pond0 = state(0, 1)
    sea1, land1, pond1 = state(-1, -2)
    return dict(lost=land0 & sea1, gained=sea0 & land1, enclosed=sea0 & pond1, opened=pond0 & sea1)
