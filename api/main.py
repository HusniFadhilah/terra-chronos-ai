"""FastAPI backend (optional; the web app runs without it). Run: uvicorn api.main:app --reload"""
import io, uuid, zipfile, pathlib, tempfile, json
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, model_validator

from terra import s2, webexport
from terra.grid import make_grid
from terra.pipeline import analyse

app = FastAPI(title="TERRA CHRONOS AI API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000"], allow_methods=["*"], allow_headers=["*"])
OUT = pathlib.Path(tempfile.gettempdir()) / "terra-jobs"


class AOI(BaseModel):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-80, le=80)
    km: float = Field(default=4, gt=0.6, le=15)


class Request(AOI):
    year_a: int = Field(ge=2017, le=2030)
    year_b: int = Field(ge=2017, le=2030)
    start: str = Field(default="06-01", pattern=r"^\d\d-\d\d$")
    end: str = Field(default="10-31", pattern=r"^\d\d-\d\d$")
    max_scenes: int = Field(default=8, ge=1, le=20)
    threshold: float = Field(default=0.6, ge=0, le=1)

    @model_validator(mode="after")
    def distinct(self):
        if self.year_a == self.year_b:
            raise ValueError("year_a and year_b must differ")
        return self


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/imagery/search")
def imagery(aoi: AOI, start: str = "2025-01-01", end: str = "2025-12-31"):
    """Availability matrix with cloud contamination measured inside the AOI."""
    grid = make_grid(aoi.lon, aoi.lat, aoi.km)
    ranked = s2.rank(s2.search(grid, start, end, 90), grid)
    return [dict(id=i.id, datetime=i.properties["datetime"], platform=i.properties.get("platform"),
                 tile_cloud_pct=i.properties.get("eo:cloud_cover"), aoi_clear_fraction=c, aoi_coverage=v,
                 native_resolution_m=[10, 20], licence="Copernicus free and open") for i, c, v in ranked]


@app.post("/analyse")
def run(req: Request):
    try:
        r = analyse(req.lon, req.lat, req.km, req.year_a, req.year_b, (req.start, req.end), req.max_scenes, req.threshold)
    except RuntimeError as e:
        raise HTTPException(404, str(e))
    job = uuid.uuid4().hex
    folder = OUT / job
    folder.mkdir(parents=True)
    grid = r["grid"]
    for year, m in r["maps"].items():
        webexport.write_tif(folder / f"landcover_{year}.tif", m["cls"], grid, nodata=255, colormap=True)
    gdf = webexport.change_polygons(r["maps"][req.year_a]["cls"], r["maps"][req.year_b]["cls"], r["change_mask"], grid,
                                    r["statistics"]["pixel_ground_area_ha"])
    gdf.to_file(folder / "change.gpkg", driver="GPKG")
    (folder / "provenance.json").write_text(json.dumps(r["provenance"]))
    with zipfile.ZipFile(OUT / f"{job}.zip", "w") as z:
        for f in folder.iterdir():
            z.write(f, f.name)
    return dict(job=job, statistics=r["statistics"], provenance=r["provenance"], download=f"/download/{job}")


@app.get("/download/{job}")
def download(job: str):
    path = OUT / f"{job}.zip"
    if not job.isalnum() or not path.exists():
        raise HTTPException(404, "unknown job")
    return FileResponse(path, filename=f"terra-{job}.zip")


@app.post("/aoi/parse")
async def parse_aoi(file: UploadFile):
    """GeoJSON, KML, GeoPackage or zipped Shapefile -> bounding box and centre."""
    import geopandas as gpd
    name = (file.filename or "").lower()
    suffix = next((s for s in (".geojson", ".json", ".kml", ".gpkg", ".zip") if name.endswith(s)), None)
    data = await file.read(10_000_001)
    if not suffix or len(data) > 10_000_000:
        raise HTTPException(400, "expected GeoJSON/KML/GPKG/zipped SHP, at most 10 MB")
    with tempfile.NamedTemporaryFile(suffix=suffix) as f:
        f.write(data); f.flush()
        try:
            gdf = gpd.read_file(f.name)
            gdf = gdf.set_crs(4326) if gdf.crs is None else gdf.to_crs(4326)
        except Exception as e:
            raise HTTPException(400, f"unreadable vector file: {type(e).__name__}")
    w, s, e, n = gdf.total_bounds
    return dict(bbox=[w, s, e, n], lon=(w + e) / 2, lat=(s + n) / 2)
