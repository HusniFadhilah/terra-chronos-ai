"""Tiled ensemble inference with temperature scaling and uncertainty."""
import json, pathlib
import numpy as np
import torch

from .config import N_CLASSES
from .unet import UNet, INPUT_SCALE

MODELS = pathlib.Path(__file__).resolve().parents[1] / "models"
SEEDS = [11, 23, 47]


def load_ensemble():
    out = []
    for s in SEEDS:
        m = UNet()
        m.load_state_dict(torch.load(MODELS / f"unet_{s}.pt", map_location="cpu", weights_only=True))
        out.append(m.eval())
    return out


def temperature():
    p = MODELS / "calibration.json"
    return json.loads(p.read_text())["temperature"] if p.exists() else 1.0


def tiled_probs(models, img, tile=256, margin=16, t=1.0):
    """img [8,H,W] uint16 -> mean probabilities [C,H,W] and per-member argmax [M,H,W]."""
    _, h, w = img.shape
    core = tile - 2 * margin
    ph, pw = (-h) % core, (-w) % core
    x = np.pad(img.astype("float32") * INPUT_SCALE, ((0, 0), (margin, margin + ph), (margin, margin + pw)), mode="reflect")
    probs = np.zeros((N_CLASSES, h + ph, w + pw), "float32")
    votes = np.zeros((len(models), h + ph, w + pw), "uint8")
    with torch.inference_mode():
        for r in range(0, h + ph, core):
            for c in range(0, w + pw, core):
                inp = torch.from_numpy(x[:, r:r + tile, c:c + tile].copy())[None]
                for i, m in enumerate(models):
                    p = torch.softmax(m(inp)[0] / t, 0)[:, margin:margin + core, margin:margin + core].numpy()
                    probs[:, r:r + core, c:c + core] += p / len(models)
                    votes[i, r:r + core, c:c + core] = p.argmax(0)
    return probs[:, :h, :w], votes[:, :h, :w]


def classify(models, img, count, t=1.0):
    """Return dict(cls, conf, entropy, disagreement). cls=255 where no clear observation."""
    probs, votes = tiled_probs(models, img, t=t)
    cls = probs.argmax(0).astype("uint8")
    conf = probs.max(0)
    entropy = -(probs * np.log(probs + 1e-9)).sum(0) / np.log(N_CLASSES)
    disagreement = (votes != cls[None]).mean(0)
    cls[count == 0] = 255
    return dict(cls=cls, conf=conf, entropy=entropy.astype("float32"), disagreement=disagreement.astype("float32"),
                probs=probs)
