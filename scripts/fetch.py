"""Download composites (+ reference labels) for training areas and case studies.
Usage: python scripts/fetch.py train | python scripts/fetch.py cases [ids...]"""
import json, sys, time, pathlib
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import config, s2, worldcover
from terra.grid import make_grid

DATA = pathlib.Path("data")


def save(name, grid, window, year, max_scenes, with_labels):
    out = DATA / f"{name}_{year}.npz"
    if out.exists():
        return
    t = time.time()
    img, count, prov = s2.composite(grid, f"{year}-{window[0]}", f"{year}-{window[1]}", max_scenes=max_scenes)
    prov.update(grid=grid.to_dict(), created=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
    extra = {"labels": worldcover.labels(grid)} if with_labels else {}
    np.savez_compressed(out, img=img, count=count, **extra)
    out.with_suffix(".json").write_text(json.dumps(prov, indent=1))
    print(f"{out.name}: {len(prov['scenes'])} scenes, valid {100*(count>0).mean():.1f}%, {time.time()-t:.0f}s", flush=True)


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    mode, ids = sys.argv[1], sys.argv[2:]
    if mode == "train":
        for name, (lon, lat) in config.TRAIN.items():
            try:
                save(name, make_grid(lon, lat, config.TRAIN_KM), ("01-01", "12-31"), 2021, 12, True)
            except Exception as e:
                print("FAILED", name, repr(e), flush=True)
    else:
        for name, c in config.CASES.items():
            if ids and name not in ids:
                continue
            g = make_grid(c["lon"], c["lat"], c["km"])
            for year in config.YEARS:
                try:
                    save(name, g, c["window"], year, 14 if name == "ikn" else 10, year == 2021)
                except Exception as e:
                    print("FAILED", name, year, repr(e), flush=True)
