"use client";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

export type ImageLayer = { id: string; url: string; opacity: number };
export type Props = {
  center: [number, number];
  corners?: [number, number][];
  images: ImageLayer[];                 // drawn in order, georeferenced to `corners`
  tiles?: string | null;                // Wayback tile template replacing the basemap
  terrain?: number | null;              // vertical exaggeration; null = 2D
  line?: [number, number][];            // measurement / AOI / profile geometry
  closed?: boolean;
  dots?: boolean;                       // draw vertex markers (measuring), off for outlines
  marker?: [number, number] | null;
  geo?: GeoJSON.FeatureCollection | null;   // extra lines, coloured by their "color" property
  onClick?: (lon: number, lat: number) => void;
  onMap?: (m: maplibregl.Map) => void;

  children?: React.ReactNode;
};

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const ATTR = "Esri, Maxar, Earthstar Geographics | Sentinel-2 © Copernicus";
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export default function MapCanvas(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const click = useRef(p.onClick);
  click.current = p.onClick;
  const marker = useRef<maplibregl.Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [noGl, setNoGl] = useState(false);

  useEffect(() => {
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
      container: el.current!, center: p.center, zoom: 11.6, maxPitch: 75, preserveDrawingBuffer: true,
      style: { version: 8, sources: {
        base: { type: "raster", tiles: [ESRI], tileSize: 256, maxzoom: 18, attribution: ATTR },
        dem: { type: "raster-dem", tiles: [DEM], tileSize: 256, maxzoom: 14, encoding: "terrarium",
          attribution: "Terrain Tiles (SRTM and others) via AWS Open Data" },
      }, layers: [{ id: "base", type: "raster", source: "base" }] },
      });
    } catch (err) {
      console.warn("MapLibre tidak bisa dijalankan (WebGL tidak tersedia)", err);
      setNoGl(true);
      return;
    }
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    m.addControl(new maplibregl.FullscreenControl(), "top-right");
    m.addControl(new maplibregl.ScaleControl(), "bottom-left");
    m.on("click", (e) => click.current?.(e.lngLat.lng, e.lngLat.lat));
    m.on("load", () => {
      m.addSource("geo", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "geo", type: "line", source: "geo", paint: { "line-color": ["get", "color"], "line-width": 2 } });
      m.addSource("line", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "line", type: "line", source: "line", paint: { "line-color": "#DAB66B", "line-width": 2.5 } });
      m.addLayer({ id: "pts", type: "circle", source: "line", paint: { "circle-radius": 4, "circle-color": "#DAB66B" } });
      setReady(true);
      p.onMap?.(m);
    });
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => { map.current?.jumpTo({ center: p.center }); }, [p.center[0], p.center[1]]);

  // basemap / Wayback release
  useEffect(() => {
    if (!ready) return;
    (map.current!.getSource("base") as maplibregl.RasterTileSource).setTiles([p.tiles || ESRI]);
  }, [ready, p.tiles]);

  useEffect(() => {
    if (!ready || !p.corners) return;
    const m = map.current!;
    const want = new Set(p.images.map((i) => `img-${i.id}`));
    for (const l of m.getStyle().layers) if (l.id.startsWith("img-") && !want.has(l.id)) { m.removeLayer(l.id); m.removeSource(l.id); }
    for (const im of p.images) {
      const id = `img-${im.id}`, coords = p.corners as any;
      const src = m.getSource(id) as maplibregl.ImageSource | undefined;
      if (!src) {
        m.addSource(id, { type: "image", url: im.url, coordinates: coords });
        m.addLayer({ id, type: "raster", source: id, paint: { "raster-resampling": "nearest", "raster-fade-duration": 0 } }, "geo");
      } else if ((src as any).url !== im.url) src.updateImage({ url: im.url, coordinates: coords });
      m.setPaintProperty(id, "raster-opacity", im.opacity);
      m.moveLayer(id, "geo");
    }
  }, [ready, p.images, p.corners]);

  useEffect(() => {
    if (!ready) return;
    (map.current!.getSource("geo") as maplibregl.GeoJSONSource).setData(p.geo ?? { type: "FeatureCollection", features: [] });
  }, [ready, p.geo]);

  useEffect(() => {
    if (!ready) return;
    const pts = p.line ?? [];
    const features: any[] = pts.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } }));
    if (pts.length > 1) features.push({ type: "Feature", properties: {},
      geometry: { type: "LineString", coordinates: p.closed ? [...pts, pts[0]] : pts } });
    (map.current!.getSource("line") as maplibregl.GeoJSONSource).setData({ type: "FeatureCollection", features });
    map.current!.setLayoutProperty("pts", "visibility", p.dots === false ? "none" : "visible");
  }, [ready, p.line, p.closed, p.dots]);

  useEffect(() => {
    marker.current?.remove();
    if (ready && p.marker) marker.current = new maplibregl.Marker({ color: "#DAB66B" }).setLngLat(p.marker).addTo(map.current!);
  }, [ready, p.marker]);

  useEffect(() => {
    if (!ready) return;
    const m = map.current!;
    if (p.terrain) { m.setTerrain({ source: "dem", exaggeration: p.terrain }); if (m.getPitch() < 30) m.easeTo({ pitch: 60 }); }
    else { m.setTerrain(null); if (m.getPitch() > 0) m.easeTo({ pitch: 0, bearing: 0 }); }
  }, [ready, p.terrain]);

  return (
    <div className="mapwrap">
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {noGl && (
        <div style={{ position: "absolute", inset: 0 }}>
          {p.images.map((im) => (
            <img key={im.id} src={im.url} alt={`Lapisan ${im.id}`}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", opacity: im.opacity, imageRendering: "pixelated" }} />
          ))}
          <p role="status" style={{ position: "absolute", left: 8, right: 8, bottom: 8, margin: 0, padding: "6px 10px", borderRadius: 8, fontSize: 12, background: "rgba(7,21,33,.85)", color: "#F5F8FF" }}>
            WebGL tidak tersedia: citra ditampilkan sebagai gambar statis. Peta dasar, zoom, klik piksel, pengukuran, dan 3D butuh WebGL.
            <br />WebGL is unavailable: static images only.
          </p>
        </div>
      )}
      {p.children}
    </div>
  );
}

/** Keep two maps on the same camera. */
export function syncMaps(a: maplibregl.Map, b: maplibregl.Map) {
  let busy = false;
  const link = (from: maplibregl.Map, to: maplibregl.Map) => from.on("move", () => {
    if (busy) return;
    busy = true;
    to.jumpTo({ center: from.getCenter(), zoom: from.getZoom(), bearing: from.getBearing(), pitch: from.getPitch() });
    busy = false;
  });
  link(a, b); link(b, a);
  b.jumpTo({ center: a.getCenter(), zoom: a.getZoom() });
}
