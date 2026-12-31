"""Compact U-Net (small enough to run in a browser with ONNX Runtime Web)."""
import torch
from torch import nn
import torch.nn.functional as F

from .config import N_CLASSES

INPUT_SCALE = 1e-4  # uint16 -> reflectance
MEAN = [0.07, 0.09, 0.09, 0.12, 0.22, 0.24, 0.17, 0.11]
STD = [0.06, 0.06, 0.07, 0.07, 0.12, 0.13, 0.09, 0.08]


def block(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True),
                         nn.Conv2d(o, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class UNet(nn.Module):
    """Input: [N,8,H,W] raw reflectance (0-1); H and W divisible by 4. Output: logits."""

    def __init__(self, w=24, n_classes=N_CLASSES):
        super().__init__()
        self.register_buffer("mean", torch.tensor(MEAN).view(1, -1, 1, 1))
        self.register_buffer("std", torch.tensor(STD).view(1, -1, 1, 1))
        self.e1, self.e2, self.e3 = block(8, w), block(w, w * 2), block(w * 2, w * 4)
        self.d2, self.d1 = block(w * 6, w * 2), block(w * 3, w)
        self.head = nn.Conv2d(w, n_classes, 1)

    def forward(self, x):
        x = (x - self.mean) / self.std
        a = self.e1(x)
        b = self.e2(F.max_pool2d(a, 2))
        c = self.e3(F.max_pool2d(b, 2))
        u = self.d2(torch.cat([F.interpolate(c, scale_factor=2, mode="nearest"), b], 1))
        u = self.d1(torch.cat([F.interpolate(u, scale_factor=2, mode="nearest"), a], 1))
        return self.head(u)
