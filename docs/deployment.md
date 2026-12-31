# Deployment

## Static web app (all five case studies, Wayback, in-browser analysis of small AOIs)
Everything under `web/out/` is static files.

    cd web && npm ci && npm run build      # output in web/out
    python3 -m http.server 3000 -d out

Vercel: import the Git repository; `vercel.json` already sets the build and output directory.

## Optional API (GeoTIFF/GeoPackage for new AOIs, Shapefile/GPKG upload)
    pip install -r requirements.txt
    uvicorn api.main:app --host 0.0.0.0 --port 8000

or `docker build -t terra . && docker run -p 3000:3000 -p 8000:8000 terra`.
The API has no authentication or rate limiting: add both before exposing it publicly.

## Reproducing the data and models
    python3 scripts/fetch.py train && python3 scripts/fetch.py cases
    python3 scripts/add_2020_labels.py
    python3 scripts/train.py all 2000
    python3 scripts/evaluate.py
    python3 scripts/analyze.py
    python3 scripts/export_onnx.py
    python3 scripts/report.py
