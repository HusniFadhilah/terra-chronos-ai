"""Train baselines and a 3-member U-Net ensemble on WorldCover weak labels.
Split: 2 km spatial blocks inside the training areas (train / validation); case studies are held out entirely.
Usage: python scripts/train.py [unet|baselines|all]"""
import json, sys, time, pathlib
import numpy as np
import torch
from torch.nn import functional as F
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, metrics
from terra.features import pixel_features
from terra.unet import UNet, INPUT_SCALE

DATA, MODELS = pathlib.Path("data"), pathlib.Path("models")
BLOCK, PATCH, VAL_EVERY = 200, 64, 5
SEEDS = [11, 23, 47]


def load_train():
    areas = []
    rng = np.random.default_rng(0)
    for name in config.TRAIN:
        z = np.load(DATA / f"{name}_2021.npz")
        img, lab = z["img"], z["labels"].copy()
        lab[z["count"] == 0] = 255
        n = lab.shape[0] // BLOCK
        blocks = [(r, c) for r in range(n) for c in range(n)]
        rng.shuffle(blocks)
        nval = max(1, len(blocks) // VAL_EVERY)
        areas.append((name, img, lab, blocks[nval:], blocks[:nval]))
    return areas


def patches(areas, which):
    """Non-crossing patches: each patch lies completely inside one block (no train/val leakage)."""
    out = []
    for a, (_, img, lab, tr, va) in enumerate(areas):
        for r, c in (tr if which == "train" else va):
            out.append((a, r * BLOCK, c * BLOCK))
    return out


def batch(areas, blocks, rng, size):
    xs, ys = [], []
    for k in rng.integers(0, len(blocks), size):
        a, r0, c0 = blocks[k]
        r = r0 + rng.integers(0, BLOCK - PATCH + 1)
        c = c0 + rng.integers(0, BLOCK - PATCH + 1)
        x = areas[a][1][:, r:r + PATCH, c:c + PATCH].astype("float32") * INPUT_SCALE
        y = areas[a][2][r:r + PATCH, c:c + PATCH]
        k90 = rng.integers(0, 4)
        x, y = np.rot90(x, k90, (1, 2)), np.rot90(y, k90, (0, 1))
        if rng.random() < 0.5:
            x, y = x[:, :, ::-1], y[:, ::-1]
        # radiometric jitter: haze / illumination differences between years
        x = x * rng.uniform(0.9, 1.1) * rng.uniform(0.96, 1.04, (8, 1, 1)) + rng.uniform(-0.01, 0.01)
        xs.append(x.astype("float32")), ys.append(y.copy())
    return torch.from_numpy(np.stack(xs)), torch.from_numpy(np.stack(ys).astype("int64"))


def val_logits(model, areas, blocks):
    model.eval()
    logits, labels = [], []
    with torch.no_grad():
        for a, r, c in blocks:
            x = torch.from_numpy(areas[a][1][:, r:r + BLOCK, c:c + BLOCK].astype("float32") * INPUT_SCALE)[None]
            logits.append(model(x)[0])
            labels.append(torch.from_numpy(areas[a][2][r:r + BLOCK, c:c + BLOCK].astype("int64")))
    return torch.stack(logits), torch.stack(labels)


def train_unet(areas, seed, steps, bs=24):
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    tr, va = patches(areas, "train"), patches(areas, "val")
    freq = np.zeros(config.N_CLASSES)
    for a, r, c in tr:
        y = areas[a][2][r:r + BLOCK, c:c + BLOCK]
        freq += np.bincount(y[y < 255], minlength=config.N_CLASSES)
    weights = torch.tensor(np.clip((freq.sum() / (freq + 1)) ** 0.35, 1, 8), dtype=torch.float32)
    # sample blocks holding rare classes more often
    rare = [b for b in tr if np.isin(areas[b[0]][2][b[1]:b[1] + BLOCK, b[2]:b[2] + BLOCK], [1, 5, 7, 8]).mean() > 0.03]
    pool = tr + rare
    model = UNet()
    opt = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=steps, pct_start=0.15)
    best, history, t0 = -1, [], time.time()
    for step in range(1, steps + 1):
        model.train()
        x, y = batch(areas, pool, rng, bs)
        loss = F.cross_entropy(model(x), y, weight=weights, ignore_index=255)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if step % 250 == 0 or step == steps:
            lg, lb = val_logits(model, areas, va)
            m = metrics.summarise(metrics.confusion(lb.numpy().astype("uint8"), lg.argmax(1).numpy()))
            history.append(dict(step=step, loss=loss.item(), val_miou=m["mean_iou"], val_oa=m["overall_accuracy"]))
            print(f"seed {seed} step {step} loss {loss.item():.3f} val mIoU {m['mean_iou']:.3f} OA {m['overall_accuracy']:.3f} {time.time()-t0:.0f}s", flush=True)
            if m["mean_iou"] > best:
                best = m["mean_iou"]
                torch.save(model.state_dict(), MODELS / f"unet_{seed}.pt")
    return dict(seed=seed, steps=steps, batch=bs, best_val_miou=best, class_weights=weights.tolist(), history=history)


def train_baselines(areas, n=240_000):
    import joblib, lightgbm as lgb
    from sklearn.ensemble import RandomForestClassifier, ExtraTreesClassifier
    rng = np.random.default_rng(1)
    X, Y = [], []
    for name, img, lab, tr, _ in areas:
        feats = pixel_features(img)
        mask = np.zeros(lab.shape, bool)
        for r, c in tr:
            mask[r * BLOCK:(r + 1) * BLOCK, c * BLOCK:(c + 1) * BLOCK] = True
        rows, cols = np.nonzero(mask & (lab < 255))
        k = rng.choice(len(rows), n // len(areas), replace=False)
        X.append(feats[:, rows[k], cols[k]].T), Y.append(lab[rows[k], cols[k]])
    X, Y = np.concatenate(X), np.concatenate(Y)
    models = dict(
        random_forest=RandomForestClassifier(60, max_depth=18, min_samples_leaf=5, n_jobs=2, random_state=1),
        extra_trees=ExtraTreesClassifier(60, max_depth=20, min_samples_leaf=5, n_jobs=2, random_state=1),
        lightgbm=lgb.LGBMClassifier(n_estimators=200, num_leaves=63, learning_rate=0.05, subsample=0.8,
                                    subsample_freq=1, colsample_bytree=0.8, random_state=1, n_jobs=2, verbose=-1))
    for name, m in models.items():
        t = time.time()
        m.fit(X, Y)
        joblib.dump(m, MODELS / f"{name}.joblib", compress=3)
        print(name, f"{time.time()-t:.0f}s", flush=True)


if __name__ == "__main__":
    MODELS.mkdir(exist_ok=True)
    torch.set_num_threads(2)
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    areas = load_train()
    if what in ("unet", "all"):
        logs = [train_unet(areas, s, steps=int(sys.argv[2]) if len(sys.argv) > 2 else 2500) for s in SEEDS]
        (MODELS / "unet_training.json").write_text(json.dumps(logs, indent=1))
    if what in ("baselines", "all"):
        train_baselines(areas)
