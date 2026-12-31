"""Export ensemble members to ONNX for in-browser inference and verify numerical parity."""
import json, sys, pathlib
import numpy as np
import torch, onnxruntime as ort
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from terra import infer

out = pathlib.Path("web/public/models"); out.mkdir(parents=True, exist_ok=True)
x = torch.rand(1, 8, 256, 256) * 0.4
files = []
for seed, model in zip(infer.SEEDS, infer.load_ensemble()):
    f = out / f"unet_{seed}.onnx"
    torch.onnx.export(model, x, f, input_names=["x"], output_names=["logits"], opset_version=17, dynamo=False)
    got = ort.InferenceSession(str(f), providers=["CPUExecutionProvider"]).run(None, {"x": x.numpy()})[0]
    with torch.no_grad():
        err = np.abs(got - model(x).numpy()).max()
    assert err < 1e-2, err
    print(f.name, f"{f.stat().st_size/1e6:.1f} MB, max logit diff {err:.2e}")
    files.append(f.name)
(out / "model.json").write_text(json.dumps(dict(files=files, temperature=infer.temperature(), tile=256, margin=16,
                                                input="8-band reflectance B02,B03,B04,B05,B08,B8A,B11,B12")))
