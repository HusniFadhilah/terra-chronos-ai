"""Agreement metrics against a reference map (labels 255 are ignored)."""
import numpy as np
from scipy.ndimage import maximum_filter, minimum_filter

from .config import N_CLASSES


def confusion(ref, pred, n=N_CLASSES):
    m = ref < n
    return np.bincount(ref[m].astype("int64") * n + pred[m], minlength=n * n).reshape(n, n)


def summarise(cm):
    cm = np.asarray(cm, "float64")
    tp, ref, pred = np.diag(cm), cm.sum(1), cm.sum(0)
    total = cm.sum()
    per = []
    for i in range(len(cm)):
        rec = tp[i] / ref[i] if ref[i] else None
        pre = tp[i] / pred[i] if pred[i] else None
        f1 = 2 * tp[i] / (ref[i] + pred[i]) if ref[i] + pred[i] else None
        iou = tp[i] / (ref[i] + pred[i] - tp[i]) if ref[i] + pred[i] - tp[i] else None
        per.append(dict(class_id=i, support=int(ref[i]), precision=pre, recall=rec, f1=f1, iou=iou, dice=f1))
    present = [p for p in per if p["support"] > 0]
    return dict(
        overall_accuracy=float(tp.sum() / total) if total else None,
        balanced_accuracy=float(np.mean([p["recall"] for p in present])),
        mean_iou=float(np.mean([p["iou"] or 0 for p in present])),
        macro_f1=float(np.mean([p["f1"] or 0 for p in present])),
        pixels=int(total), per_class=per, confusion=cm.astype("int64").tolist())


def boundaries(a):
    return maximum_filter(a, 3) != minimum_filter(a, 3)


def boundary_f1(ref, pred, tol=2):
    """Boundary F1 with a tolerance of `tol` pixels."""
    br, bp = boundaries(ref) & (ref != 255), boundaries(pred) & (ref != 255)
    if not br.any() or not bp.any():
        return None
    k = 2 * tol + 1
    precision = (bp & maximum_filter(br, k)).sum() / bp.sum()
    recall = (br & maximum_filter(bp, k)).sum() / br.sum()
    return float(2 * precision * recall / (precision + recall + 1e-9))


def calibration(prob_max, correct, bins=15):
    edges = np.linspace(0, 1, bins + 1)
    ece, table = 0.0, []
    for lo, hi in zip(edges[:-1], edges[1:]):
        m = (prob_max > lo) & (prob_max <= hi)
        if m.any():
            conf, acc = float(prob_max[m].mean()), float(correct[m].mean())
            ece += m.mean() * abs(conf - acc)
            table.append(dict(confidence=conf, agreement=acc, fraction=float(m.mean())))
    return float(ece), table


def brier(probs, ref):
    """probs [C,N], ref [N] -> multiclass Brier score."""
    onehot = np.eye(probs.shape[0], dtype="float32")[ref].T
    return float(((probs - onehot) ** 2).sum(0).mean())
