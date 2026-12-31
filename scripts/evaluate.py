"""Calibrate on validation blocks, then score every model on the held-out case-study areas.
Writes models/calibration.json and models/validation.json."""
import json, sys, time, pathlib
import numpy as np
import torch
from torch.nn import functional as F
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from terra import config, metrics, infer
from terra.features import pixel_features
import train as tr

torch.set_num_threads(2)
M = pathlib.Path("models")
models = infer.load_ensemble()

# ---- temperature scaling on validation blocks of the TRAINING areas (never the test areas)
areas = tr.load_train()
logits = []
for m in models:
    lg, lb = tr.val_logits(m, areas, tr.patches(areas, "val"))
    logits.append(lg)
lab = lb.flatten()
keep = torch.nonzero(lab < 255).flatten()
keep = keep[torch.randperm(len(keep), generator=torch.Generator().manual_seed(0))[:300_000]]
stack = torch.stack([l.permute(0, 2, 3, 1).reshape(-1, config.N_CLASSES)[keep] for l in logits])
y = lab[keep]
def nll(t):
    return float(F.nll_loss(torch.log(torch.softmax(stack / t, -1).mean(0) + 1e-9), y))
grid_t = [round(x, 2) for x in np.arange(0.6, 2.61, 0.05)]
T = min(grid_t, key=nll)
(M / "calibration.json").write_text(json.dumps(dict(temperature=T, nll_before=nll(1.0), nll_after=nll(T),
                                                    fitted_on="validation blocks of training areas")))
print("temperature", T)


def evaluate(predict, year):
    cm = np.zeros((config.N_CLASSES, config.N_CLASSES), "int64")
    per_area, bf, pmax, corr, br, n = {}, [], [], [], 0.0, 0
    rng = np.random.default_rng(0)
    seconds = 0
    for name in config.CASES:
        z = np.load(f"data/{name}_{year}.npz")
        img, ref = z["img"], z["labels"].copy()
        ref[z["count"] == 0] = 255
        t0 = time.time()
        probs = predict(img)
        seconds += time.time() - t0
        pred = probs.argmax(0).astype("uint8")
        c = metrics.confusion(ref, pred)
        cm += c
        s = metrics.summarise(c)
        per_area[name] = dict(overall_accuracy=s["overall_accuracy"], mean_iou=s["mean_iou"])
        bf.append(metrics.boundary_f1(ref, pred))
        valid = np.flatnonzero(ref.ravel() < 255)
        k = rng.choice(valid, 100_000, replace=False)
        p = probs.reshape(config.N_CLASSES, -1)[:, k]
        r = ref.ravel()[k]
        pmax.append(p.max(0)); corr.append(p.argmax(0) == r)
        br += metrics.brier(p, r) * len(k); n += len(k)
    out = metrics.summarise(cm)
    ece, table = metrics.calibration(np.concatenate(pmax), np.concatenate(corr))
    out.update(per_area=per_area, boundary_f1=float(np.mean(bf)), ece=ece, reliability=table, brier=br / n,
               inference_seconds=round(seconds, 1))
    return out


def unet_pred(members, t):
    return lambda img: infer.tiled_probs(members, img, t=t)[0]


def sk_pred(model):
    def f(img):
        x = pixel_features(img)
        flat = x.reshape(x.shape[0], -1).T
        out = np.zeros((config.N_CLASSES, flat.shape[0]), "float32")
        for i in range(0, len(flat), 200_000):
            p = model.predict_proba(flat[i:i + 200_000])
            out[model.classes_.astype(int), i:i + 200_000] = p.T
        return out.reshape(config.N_CLASSES, *img.shape[1:])
    return f


import joblib
candidates = {"unet_ensemble": unet_pred(models, T), "unet_single": unet_pred(models[:1], T)}
for n_ in ("random_forest", "extra_trees", "lightgbm"):
    if (M / f"{n_}.joblib").exists():
        candidates[n_] = sk_pred(joblib.load(M / f"{n_}.joblib"))
report = dict(
    reference="ESA WorldCover (weak labels produced by another model; NOT field-verified ground truth)",
    test_areas=list(config.CASES), training_areas=list(config.TRAIN), temperature=T,
    note="Scores are agreement with the reference map on areas never used in training.",
    spatial_holdout_2021={}, temporal_holdout_2020={})
for name, f in candidates.items():
    for key, year in (("spatial_holdout_2021", 2021), ("temporal_holdout_2020", 2020)):
        r = evaluate(f, year)
        report[key][name] = r
        print(f"{name:14s} {year} OA {r['overall_accuracy']:.3f} mIoU {r['mean_iou']:.3f} bF1 {r['boundary_f1']:.3f} ECE {r['ece']:.3f}", flush=True)
    (M / "validation.json").write_text(json.dumps(report, indent=1))
