"""Post-classification comparison, spectral change vector analysis and area statistics."""
import numpy as np

from .config import N_CLASSES


def areas_ha(cls, pixel_ha):
    return (np.bincount(cls[cls < N_CLASSES], minlength=N_CLASSES) * pixel_ha).tolist()


def transition_matrix(a, b, pixel_ha, mask=None):
    """Hectares from class (row, date A) to class (column, date B)."""
    m = (a < N_CLASSES) & (b < N_CLASSES)
    if mask is not None:
        m &= mask
    return (np.bincount(a[m].astype(int) * N_CLASSES + b[m], minlength=N_CLASSES ** 2)
            .reshape(N_CLASSES, N_CLASSES) * pixel_ha).tolist()


def change_mask(a, b, conf_a, conf_b, threshold=0.6):
    return (a < N_CLASSES) & (b < N_CLASSES) & (a != b) & (conf_a >= threshold) & (conf_b >= threshold)


def persistent_change(maps, confs, threshold=0.6):
    """Change that holds in the first TWO and the last TWO years (suppresses one-year noise)."""
    a0, a1, b0, b1 = maps[0], maps[1], maps[-2], maps[-1]
    return change_mask(a0, b1, confs[0], confs[-1], threshold) & (a0 == a1) & (b0 == b1)


def cva_magnitude(img_a, img_b):
    """Euclidean reflectance difference over all 8 bands (Change Vector Analysis)."""
    d = img_b.astype("float32") / 1e4 - img_a.astype("float32") / 1e4
    return np.sqrt((d * d).sum(0))


def summarise(a_ha, b_ha, matrix, years_apart):
    m = np.array(matrix)
    out = []
    for i in range(N_CLASSES):
        gain, loss = float(m[:, i].sum() - m[i, i]), float(m[i, :].sum() - m[i, i])
        out.append(dict(class_id=i, area_a_ha=a_ha[i], area_b_ha=b_ha[i], gross_gain_ha=gain, gross_loss_ha=loss,
                        net_change_ha=b_ha[i] - a_ha[i],
                        relative_change_pct=(100 * (b_ha[i] - a_ha[i]) / a_ha[i]) if a_ha[i] > 0 else None,
                        annual_change_ha=(b_ha[i] - a_ha[i]) / years_apart if years_apart else None))
    return out
