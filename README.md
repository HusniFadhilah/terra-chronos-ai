# TERRA CHRONOS AI
**See the Earth Change. Understand Why.**

Live demo: https://terra-chronos-ai.vercel.app (the interactive map needs WebGL; without it the layers are shown as static images).

Land cover mapping and change detection from real Sentinel-2 imagery, with uncertainty and provenance.
Case studies: Semarang, IKN (East Kalimantan), Dieng Plateau, coastal Demak, Jakarta; 2019–2026.

## What it does
- Cloud-masked Sentinel-2 composites, 9-class segmentation (3-member U-Net ensemble), confidence and disagreement maps
- Change between any two years with confidence and persistence filters, transition matrix, Sankey, areas in hectares
- Map with swipe, timeline, spectral indices, pixel inspector, 3D terrain, measurement and elevation profile
- Analysis of a new small AOI directly in the browser (ONNX), no server or API key
- Change events from the yearly series (location, interval, before/after crops, your review status)
- Landscape ecology metrics with configurable mapping unit and edge depth
- Land surface temperature and surface urban heat island from Landsat 8/9 (case studies)
- Scene quality reports and between-year radiometric / geometric consistency
- Stratified-sampling accuracy assessment with area-adjusted estimates; field observations stored on the device
- Publication map (PNG with scale bar, north arrow, legend); exports (GeoTIFF/COG, GeoJSON, GPKG, Shapefile, GeoParquet, CSV, Excel, STAC, printable report)

Status of every requested capability: `docs/feature-matrix.md` (Indonesian).

## Read this before using the numbers
- Maps are **model estimates**. Accuracy figures are **agreement with ESA WorldCover**, not field accuracy. See `docs/validation.md`.
- Change accuracy has not been assessed. Treat change polygons as candidates to verify.
- Land cover is not land use.

## Coast and water (Semarang, Demak, Jakarta)

- Yearly shorelines from Sentinel-2 (MNDWI), 100 m transects, land lost/gained: `python scripts/coast.py`. Tide is not corrected.
- Water-like surface frequency from Sentinel-1 RTC radar (fixed -15 dB VV): `python scripts/radar.py`. Not a verified flood map.

## Not implemented
Verified flood-event mapping, hydrology, carbon, soil and parcel analysis, forecasting and scenarios,
monitoring alerts, AI assistant, multi-user workspaces, CesiumJS, PostGIS, foundation models and SAM.

## Layout
`terra/` library · `scripts/` pipeline · `api/` FastAPI · `web/` Next.js app · `models/` checkpoints and metrics ·
`notebooks/` · `docs/` (feature matrix, data audit, validation, deployment) · `tests/`

## Run
See `docs/deployment.md`. Tests: `pytest -q` and `cd web && npm test`.
