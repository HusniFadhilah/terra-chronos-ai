# Data audit (checked 2026-12-31)

| Source | Used? | Resolution | Access / licence | Notes |
|---|---|---|---|---|
| Sentinel-2 L2A (Element 84 Earth Search, AWS COGs) | **Yes – analysis** | 10 m (B02,B03,B04,B08), 20 m (B05,B8A,B11,B12) | Free, no key; Copernicus open licence | The `earthsearch:boa_offset_applied` flag is wrong for some items (see below), so the pixels are checked before the 1000 DN offset is removed |
| ESA WorldCover 2021 v200 / 2020 v100 | **Yes – weak labels** | 10 m | CC BY 4.0 | A model product, not field truth |
| Esri World Imagery Wayback | **Yes – display only** | varies | Esri terms; attribution | Publication date is not acquisition date; no scraping, no indices from RGB tiles |
| AWS Terrain Tiles (Terrarium) | **Yes – 3D and profiles** | ~30 m source over Indonesia | Open data, attribution | Not a high-accuracy DEM |
| OpenStreetMap Nominatim | Yes – place search | – | ODbL; usage policy, low volume only | |
| Landsat 8/9 C2 L2 surface temperature (Microsoft Planetary Computer) | **Yes – analysis** (five case studies) | ~100 m native thermal, delivered at 30 m | Free; anonymous short-lived token; USGS public domain | Surface temperature, not air temperature; QA_PIXEL cloud mask with 2 px dilation |
| Sentinel-1 RTC (IW, VV) | Used for water-like surface (Semarang, Demak, Jakarta) | 10 m pixels | Copernicus Sentinel data; RTC processing by Microsoft Planetary Computer (collection `sentinel-1-rtc`, anonymous token) | 5×5 median, fixed −15 dB; smooth surfaces look like water, wind-roughened water and flooding between buildings are missed |
| Landsat 4–7, optical bands | Not integrated | 30 m | Free (USGS) | Needed for pre-2017 history |
| PIKSEL (BIG) | Not integrated | – | https://piksel.big.go.id, launched 2026-08-18 | Public API terms not reviewed |
| Planet NICFI basemaps | Not integrated | <5 m | The NICFI programme has ended; Planet now offers a low-cost, non-commercial "Tropical Forest Observatory" | Not free-first |
| OpenAerialMap | Not integrated | cm–m | Per-image licence (mostly CC BY 4.0) | Sparse coverage |
| Vantor (Maxar) Open Data | Not integrated | sub-metre | CC BY-NC 4.0 | Disaster events only; non-commercial |

## Ingestion defect found and fixed (2026-12-31)

Some baseline-04.00 items are flagged `boa_offset_applied: false` although their pixels already have the
1000 DN offset removed. The first release subtracted it again. Four scenes used in the 2022 composites of
Semarang, IKN, Demak and Jakarta were affected (dark pixels clipped towards zero). The pipeline and the
in-browser path now subtract the offset only if at most 1% of clear red pixels lie below 900 DN. Those four
composites and everything derived from them were recomputed. Training and validation data (2020, 2021 and the
training areas) were not affected.
