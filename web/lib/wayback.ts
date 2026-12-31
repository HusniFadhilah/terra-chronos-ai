/** Esri World Imagery Wayback: display-only. Publication date is NOT the acquisition date. */
export type Release = { num: number; date: string; tiles: string; metadata: string };

export async function releases(): Promise<Release[]> {
  const cfg = await (await fetch("https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json")).json();
  return Object.entries<any>(cfg).map(([num, v]) => ({
    num: Number(num), date: (v.itemTitle.match(/\d{4}-\d{2}-\d{2}/) ?? [""])[0],
    tiles: v.itemURL.replace("{level}", "{z}").replace("{row}", "{y}").replace("{col}", "{x}"),
    metadata: v.metadataLayerUrl,
  })).filter((r) => r.date).sort((a, b) => b.date.localeCompare(a.date));
}

export const tileXY = (lon: number, lat: number, z: number) => {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)];
};

/** Releases whose imagery actually changed at this location (tilemap "select" chain). */
export async function localChanges(all: Release[], lon: number, lat: number, z: number, onStep?: (n: number) => void) {
  const [x, y] = tileXY(lon, lat, z);
  const out: Release[] = [];
  let i = 0;
  while (i < all.length) {
    const url = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tilemap/${all[i].num}/${z}/${y}/${x}`;
    const j = await (await fetch(url)).json();
    if (!j.data?.[0]) { i++; continue; }
    const num = j.select?.[0] ?? all[i].num;
    const k = all.findIndex((r) => r.num === num);
    const hit = k >= 0 ? k : i;
    out.push(all[hit]);
    onStep?.(out.length);
    i = hit + 1;
  }
  return out;
}

/** Actual acquisition date, provider and native resolution at a point. */
export async function acquisition(r: Release, lon: number, lat: number, z: number) {
  const layer = Math.min(13, Math.max(0, 23 - z));
  const q = new URLSearchParams({ f: "json", geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326",
    spatialRel: "esriSpatialRelIntersects", returnGeometry: "false", outFields: "SRC_DATE2,NICE_NAME,SRC_RES,SRC_ACC,NICE_DESC" });
  const j = await (await fetch(`${r.metadata}/${layer}/query?${q}`)).json();
  const a = j.features?.[0]?.attributes;
  return a ? { date: a.SRC_DATE2 ? new Date(a.SRC_DATE2).toISOString().slice(0, 10) : "tidak tersedia",
    provider: `${a.NICE_DESC ?? ""} ${a.NICE_NAME ?? ""}`.trim(), resolution: a.SRC_RES, accuracy: a.SRC_ACC } : null;
}
