"""Change events from a yearly land cover series.

A pixel has a persistent transition when its yearly labels are best explained by ONE step A -> B:
at least MIN_SIDE usable years on each side and at least MIN_FIT of usable years agreeing with the step.
Years whose confidence is below the threshold do not vote. Back-and-forth (seasonal, tidal, noisy) series
do not fit a single step and are left out. Events are connected components of one transition type.
"""
import numpy as np
from scipy import ndimage
from rasterio.features import shapes
from shapely.geometry import shape
from shapely.ops import unary_union

MIN_SIDE, MIN_FIT = 2, 0.85


def step_fit(labels, conf, n_classes=9, threshold=0.6, min_side=MIN_SIDE, min_fit=MIN_FIT):
    """labels, conf: [T, H, W]. Returns from, to, k (index of first 'after' year), fit, mean_conf; from=-1 if none."""
    T, H, W = labels.shape
    usable = (labels < n_classes) & (conf >= threshold)
    onehot = np.stack([(labels == c) & usable for c in range(n_classes)], axis=1).astype("uint8")  # [T,C,H,W]
    cum = np.cumsum(onehot, axis=0, dtype="uint8")
    total, n = cum[-1], usable.sum(0)
    best_hits = np.zeros((H, W), "int16")
    frm, to, at = np.full((H, W), -1, "int8"), np.full((H, W), -1, "int8"), np.zeros((H, W), "int8")
    for k in range(min_side, T - min_side + 1):
        before, after = cum[k - 1], total - cum[k - 1]
        a, b = before.argmax(0), after.argmax(0)
        na, nb = before.max(0), after.max(0)
        ok = (a != b) & (usable[:k].sum(0) >= min_side) & (usable[k:].sum(0) >= min_side)
        hits = na.astype("int16") + nb
        better = ok & (hits > best_hits)
        best_hits[better], frm[better], to[better], at[better] = hits[better], a[better], b[better], k
    fit = best_hits / np.maximum(n, 1)
    none = (frm < 0) | (fit < min_fit) | (n < 2 * min_side)
    frm[none] = -1
    idx = np.arange(T)[:, None, None]
    agree = usable & (((idx < at) & (labels == frm)) | ((idx >= at) & (labels == to)))
    mean_conf = np.where(agree, conf, 0).sum(0) / np.maximum(agree.sum(0), 1)
    fit[none] = 0
    return frm, to, at, fit, mean_conf


def events(labels, conf, years, grid, pixel_ha, names, min_ha=0.5, threshold=0.6):
    """One feature per connected patch of the same from->to transition, largest first."""
    frm, to, at, fit, mconf = step_fit(labels, conf, len(names), threshold)
    out = []
    code = np.where(frm >= 0, frm.astype("int16") * 16 + to, -1)
    eight = np.ones((3, 3), int)
    for c in np.unique(code[code >= 0]):
        lab, n = ndimage.label(code == c, structure=eight)
        if not n:
            continue
        sizes = np.bincount(lab.ravel())
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            if sizes[i] * pixel_ha < min_ha:
                continue
            m = lab[sl] == i
            ks = np.bincount(at[sl][m], minlength=len(years))
            k = int(ks.argmax())
            tr = grid.transform * grid.transform.translation(sl[1].start, sl[0].start)
            geom = unary_union([shape(g) for g, v in shapes(m.astype("uint8"), mask=m, transform=tr, connectivity=4)])
            a, b = int(c) // 16, int(c) % 16
            out.append(dict(
                from_id=a, to_id=b, from_class=names[a], to_class=names[b],
                area_ha=round(float(sizes[i] * pixel_ha), 2),
                last_before=int(years[k - 1]), first_after=int(years[k]),
                interval_share=round(float(ks[k] / m.sum()), 2),
                years_after=len(years) - k, fit=round(float(fit[sl][m].mean()), 3),
                confidence=round(float(mconf[sl][m].mean()), 3),
                status="candidate - not verified", geometry=geom))
    out.sort(key=lambda e: -e["area_ha"])
    for i, e in enumerate(out, 1):
        e["id"] = i
    return out, dict(pixels_with_step=int((frm >= 0).sum()))
