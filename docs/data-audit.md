# Data audit (checked 2026-12-31)

| Source | Used? | Resolution | Access / licence | Notes |
|---|---|---|---|---|
| Sentinel-2 L2A (Element 84 Earth Search, AWS COGs) | **Yes – analysis** | 10 m (B02,B03,B04,B08), 20 m (B05,B8A,B11,B12) | Free, no key; Copernicus open licence | DN already harmonised in `sentinel-2-l2a` when `earthsearch:boa_offset_applied`; verified on real pixels |
| ESA WorldCover 2021 v200 / 2020 v100 | **Yes – weak labels** | 10 m | CC BY 4.0 | A model product, not field truth |
| Esri World Imagery Wayback | **Yes – display only** | varies | Esri terms; attribution | Publication date is not acquisition date; no scraping, no indices from RGB tiles |
| AWS Terrain Tiles (Terrarium) | **Yes – 3D and profiles** | ~30 m source over Indonesia | Open data, attribution | Not a high-accuracy DEM |
| OpenStreetMap Nominatim | Yes – place search | – | ODbL; usage policy, low volume only | |
| Sentinel-1 GRD | Not integrated | 10 m | Free (Copernicus) | SAR would help in cloudy seasons |
| Landsat 4–9 C2 L2 | Not integrated | 30 m | Free (USGS) | Needed for pre-2017 history |
| PIKSEL (BIG) | Not integrated | – | https://piksel.big.go.id, launched 2026-08-18 | Public API terms not reviewed |
| Planet NICFI basemaps | Not integrated | <5 m | The NICFI programme has ended; Planet now offers a low-cost, non-commercial "Tropical Forest Observatory" | Not free-first |
| OpenAerialMap | Not integrated | cm–m | Per-image licence (mostly CC BY 4.0) | Sparse coverage |
| Vantor (Maxar) Open Data | Not integrated | sub-metre | CC BY-NC 4.0 | Disaster events only; non-commercial |
