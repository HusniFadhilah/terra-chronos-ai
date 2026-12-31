"""Attach WorldCover 2020 (v100) to case-study 2020 composites for the temporal holdout."""
import sys, pathlib
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, worldcover
from terra.grid import make_grid

for name, c in config.CASES.items():
    p = pathlib.Path(f"data/{name}_2020.npz")
    z = dict(np.load(p))
    z["labels"] = worldcover.labels(make_grid(c["lon"], c["lat"], c["km"]), 2020)
    np.savez_compressed(p, **z)
    print(name, "ok")
