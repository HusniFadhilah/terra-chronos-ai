/** On-demand analysis of any AOI, entirely in the browser: STAC search -> COG range reads ->
 *  SCL masking -> median composite -> ONNX U-Net ensemble. Mirrors terra/s2.py and terra/infer.py. */
import { fromUrl, Pool } from "geotiff";
import proj4 from "proj4";
import { areas, BAND_MAX, N_CLASSES, pixelHa } from "./analysis";
import { fromMerc, toMerc } from "./geo";
import type { Dataset, PerYear, WebGrid, YearLayer } from "./types";

const STAC = "https://earth-search.aws.element84.com/v1/search";
const ASSETS = ["blue", "green", "red", "rededge1", "nir", "nir08", "swir16", "swir22"];
const BAD = new Set([0, 1, 3, 8, 9, 10, 11]);
export const MAX_KM = 8;
const TILE = 256, MARGIN = 16, CORE = TILE - 2 * MARGIN;

export function gridFor(bbox: [number, number, number, number]): WebGrid {
  const [w, s, e, n] = bbox;
  const [x0, y0] = toMerc(w, s), [x1, y1] = toMerc(e, n);
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180), res = 10 / k;
  const width = Math.round((x1 - x0) / res) & ~1, height = Math.round((y1 - y0) / res) & ~1;
  if (width < 64 || height < 64) throw new Error("AOI terlalu kecil (minimal ~0,65 km per sisi)");
  if (width * 10 > MAX_KM * 1000 + 100 || height * 10 > MAX_KM * 1000 + 100) throw new Error(`AOI maksimal ${MAX_KM} × ${MAX_KM} km di browser`);
  const [e2, s2] = fromMerc(x0 + width * res, y1 - height * res);
  return { width, height, res, corners: [[w, n], [e2, n], [e2, s2], [w, s2]] };
}

async function search(g: WebGrid, start: string, end: string) {
  const body = { collections: ["sentinel-2-l2a"], limit: 100, datetime: `${start}T00:00:00Z/${end}T23:59:59Z`,
    bbox: [g.corners[0][0], g.corners[2][1], g.corners[1][0], g.corners[0][1]], query: { "eo:cloud_cover": { lt: 70 } } };
  const r = await fetch(STAC, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`STAC ${r.status}`);
  const best = new Map<string, any>();
  for (const f of (await r.json()).features) {
    if (![...ASSETS, "scl"].every((a) => f.assets[a]?.href.endsWith(".tif"))) continue;
    const key = f.properties.datetime.slice(0, 10) + (f.properties["grid:code"] ?? f.id.split("_")[1]);
    const old = best.get(key);
    if (!old || String(f.properties["s2:processing_baseline"]) > String(old.properties["s2:processing_baseline"])) best.set(key, f);
  }
  return [...best.values()].sort((a, b) => a.properties["eo:cloud_cover"] - b.properties["eo:cloud_cover"]);
}

/** Source CRS coordinates of every target pixel centre (computed on a coarse lattice, then interpolated). */
function lattice(g: WebGrid, epsg: number) {
  const zone = epsg % 100, south = epsg >= 32700;
  const def = `+proj=utm +zone=${zone} ${south ? "+south " : ""}+datum=WGS84 +units=m`;
  const [x0, y0] = toMerc(g.corners[0][0], g.corners[0][1]);
  const at = (c: number, r: number) => proj4("WGS84", def, fromMerc(x0 + c * g.res, y0 - r * g.res) as [number, number]);
  const step = 32, nx = Math.ceil(g.width / step) + 2, ny = Math.ceil(g.height / step) + 2;
  const nodes = Array.from({ length: nx * ny }, (_, i) => at((i % nx) * step, Math.floor(i / nx) * step));
  return (c: number, r: number): [number, number] => {
    const u = (c + 0.5) / step, v = (r + 0.5) / step, i = u | 0, j = v | 0, fu = u - i, fv = v - j;
    const p = (a: number, b: number, k: number) => nodes[b * nx + a][k];
    const mix = (k: number) => (p(i, j, k) * (1 - fu) + p(i + 1, j, k) * fu) * (1 - fv) + (p(i, j + 1, k) * (1 - fu) + p(i + 1, j + 1, k) * fu) * fv;
    return [mix(0), mix(1)];
  };
}

/** Read one COG over the target grid (nearest neighbour). 0 = outside / nodata. */
async function readBand(href: string, g: WebGrid, epsg: number, pool: Pool) {
  const img = await (await fromUrl(href)).getImage();
  const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
  const at = lattice(g, epsg);
  const xs = new Int32Array(g.width * g.height), ys = new Int32Array(g.width * g.height);
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  for (let r = 0, i = 0; r < g.height; r++) for (let c = 0; c < g.width; c++, i++) {
    const [x, y] = at(c, r);
    const px = Math.floor((x - ox) / rx), py = Math.floor((y - oy) / ry);
    if (px < 0 || py < 0 || px >= img.getWidth() || py >= img.getHeight()) { xs[i] = -1; continue; }
    xs[i] = px; ys[i] = py;
    if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
  }
  const out = new Uint16Array(g.width * g.height);
  if (maxX < 0) return out;
  const w = maxX - minX + 1;
  const data = (await img.readRasters({ window: [minX, minY, maxX + 1, maxY + 1], pool }) as any)[0];
  for (let i = 0; i < out.length; i++) if (xs[i] >= 0) out[i] = data[(ys[i] - minY) * w + (xs[i] - minX)];
  return out;
}

/** The catalogue's offset flag is wrong for some items, so check the pixels before subtracting. */
function offsetPresent(dn: Uint16Array, scl: Uint16Array, off: number) {
  let n = 0, below = 0;
  for (let i = 0; i < dn.length; i++) if (dn[i] > 0 && !BAD.has(scl[i])) { n++; if (dn[i] < 0.9 * off) below++; }
  return below <= 0.01 * n;
}

async function composite(g: WebGrid, items: any[], maxScenes: number, pool: Pool, log: (s: string) => void) {
  const epsgOf = (it: any) => it.properties["proj:epsg"] ?? Number(String(it.properties["proj:code"]).split(":")[1]);
  const used: { it: any; scl: Uint16Array; bands: Uint16Array[]; clear: number }[] = [];
  for (const it of items) {
    if (used.length >= maxScenes) break;
    const epsg = epsgOf(it);
    const scl = await readBand(it.assets.scl.href, g, epsg, pool);
    let clear = 0;
    for (let i = 0; i < scl.length; i++) if (!BAD.has(scl[i])) clear++;
    clear /= scl.length;
    if (clear < 0.25) continue;
    log(`  ${it.properties.datetime.slice(0, 10)} · jernih ${(100 * clear).toFixed(0)}%`);
    const bands = await Promise.all(ASSETS.map((a) => readBand(it.assets[a].href, g, epsg, pool)));
    const p = it.properties;
    const flagged = Number(p["s2:processing_baseline"]) >= 4 && !p["earthsearch:boa_offset_applied"] ? 1000 : 0;
    const off = flagged && offsetPresent(bands[ASSETS.indexOf("red")], scl, flagged) ? flagged : 0;
    if (off) for (const b of bands) for (let i = 0; i < b.length; i++) if (b[i]) b[i] = Math.max(1, b[i] - off);
    used.push({ it, scl, bands, clear });
  }
  if (!used.length) throw new Error("Tidak ada citra cukup jernih pada jendela waktu ini");
  const n = g.width * g.height;
  const img = Array.from({ length: 8 }, () => new Uint16Array(n));
  const count = new Uint8Array(n);
  const buf = new Float64Array(used.length);
  for (let i = 0; i < n; i++) {
    const ok = used.filter((u) => !BAD.has(u.scl[i]) && u.bands.every((b) => b[i] > 0));
    count[i] = ok.length;
    if (!ok.length) continue;
    for (let b = 0; b < 8; b++) {
      for (let k = 0; k < ok.length; k++) buf[k] = ok[k].bands[b][i];
      const s = buf.subarray(0, ok.length).sort();
      img[b][i] = Math.round((s[(ok.length - 1) >> 1] + s[ok.length >> 1]) / 2);
    }
  }
  return { img, count, used };
}

declare global { interface Window { ort?: any } }
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
let sessions: Promise<{ s: any[]; t: number }> | null = null;
function loadModels() {
  return (sessions ??= (async () => {
    if (!window.ort) await new Promise<void>((res, rej) => {
      const el = document.createElement("script");
      el.src = ORT + "ort.wasm.min.js"; el.onload = () => res(); el.onerror = () => rej(new Error("Gagal memuat ONNX Runtime"));
      document.head.appendChild(el);
    });
    window.ort.env.wasm.wasmPaths = ORT;
    window.ort.env.wasm.numThreads = 1;
    const meta = await (await fetch("/models/model.json")).json();
    const s = await Promise.all(meta.files.map((f: string) => window.ort.InferenceSession.create(`/models/${f}`)));
    return { s, t: meta.temperature };
  })().catch((e) => { sessions = null; throw e; }));
}

const reflect = (i: number, n: number) => { while (i < 0 || i >= n) i = i < 0 ? -i : 2 * n - 2 - i; return i; };

async function infer(g: WebGrid, img: Uint16Array[], count: Uint8Array, log: (s: string) => void) {
  const { s: models, t: temp } = await loadModels();
  const n = g.width * g.height;
  const cls = new Uint8Array(n).fill(255), conf = new Uint8Array(n), dis = new Uint8Array(n);
  const tiles = Math.ceil(g.width / CORE) * Math.ceil(g.height / CORE);
  let done = 0;
  for (let r0 = 0; r0 < g.height; r0 += CORE) for (let c0 = 0; c0 < g.width; c0 += CORE) {
    const x = new Float32Array(8 * TILE * TILE);
    for (let b = 0; b < 8; b++) for (let y = 0; y < TILE; y++) {
      const sy = reflect(r0 - MARGIN + y, g.height);
      for (let xx = 0; xx < TILE; xx++) x[b * TILE * TILE + y * TILE + xx] = img[b][sy * g.width + reflect(c0 - MARGIN + xx, g.width)] * 1e-4;
    }
    const probs: Float32Array[] = [];
    for (const m of models) {
      const out = await m.run({ x: new window.ort.Tensor("float32", x, [1, 8, TILE, TILE]) });
      probs.push(out.logits.data as Float32Array);
    }
    for (let y = 0; y < CORE && r0 + y < g.height; y++) for (let xx = 0; xx < CORE && c0 + xx < g.width; xx++) {
      const i = (r0 + y) * g.width + c0 + xx, j = (y + MARGIN) * TILE + xx + MARGIN;
      if (!count[i]) continue;
      const mean = new Array(N_CLASSES).fill(0), votes: number[] = [];
      for (const p of probs) {
        let mx = -1e30;
        for (let k = 0; k < N_CLASSES; k++) mx = Math.max(mx, p[k * TILE * TILE + j] / temp);
        const e = new Array(N_CLASSES);
        let sum = 0, arg = 0;
        for (let k = 0; k < N_CLASSES; k++) { e[k] = Math.exp(p[k * TILE * TILE + j] / temp - mx); sum += e[k]; if (e[k] > e[arg]) arg = k; }
        votes.push(arg);
        for (let k = 0; k < N_CLASSES; k++) mean[k] += e[k] / sum / probs.length;
      }
      let best = 0;
      for (let k = 1; k < N_CLASSES; k++) if (mean[k] > mean[best]) best = k;
      cls[i] = best; conf[i] = Math.round(mean[best] * 255);
      dis[i] = Math.round((votes.filter((v) => v !== best).length / votes.length) * 255);
    }
    log(`  inferensi tile ${++done}/${tiles}`);
    await new Promise((res) => setTimeout(res));
  }
  return { cls, conf, dis };
}

function rgbUrl(g: WebGrid, img: Uint16Array[]) {
  const cv = document.createElement("canvas");
  cv.width = g.width; cv.height = g.height;
  const ctx = cv.getContext("2d")!, d = ctx.createImageData(g.width, g.height);
  for (let i = 0; i < g.width * g.height; i++) {
    [2, 1, 0].forEach((b, c) => (d.data[i * 4 + c] = 255 * Math.min(1, img[b][i] / 2500) ** (1 / 1.4)));
    d.data[i * 4 + 3] = img[2][i] ? 255 : 0;
  }
  ctx.putImageData(d, 0, 0);
  return cv.toDataURL("image/png");
}

function half(g: WebGrid, a: ArrayLike<number>, scale: number) {
  const w = g.width >> 1, h = g.height >> 1, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.min(255, Math.round(a[2 * y * g.width + 2 * x] * scale));
  return out;
}

export async function analyseAoi(bbox: [number, number, number, number], years: number[], window_: [string, string],
  maxScenes: number, log: (s: string) => void, inside?: (lon: number, lat: number) => boolean): Promise<Dataset> {
  const g = gridFor(bbox), pool = new Pool();
  const layers = new Map<number, YearLayer>(), per: PerYear[] = [];
  const lat = (g.corners[0][1] + g.corners[2][1]) / 2, ha = pixelHa(g.res, lat);
  const [x0, y0] = toMerc(g.corners[0][0], g.corners[0][1]);
  let mask: Uint8Array | null = null;
  if (inside) {
    mask = new Uint8Array(g.width * g.height);
    for (let r = 0, i = 0; r < g.height; r++) for (let c = 0; c < g.width; c++, i++) {
      const [lon, la] = fromMerc(x0 + (c + 0.5) * g.res, y0 - (r + 0.5) * g.res);
      mask[i] = inside(lon, la) ? 1 : 0;
    }
  }
  try {
    for (const year of years) {
      log(`${year}: mencari citra Sentinel-2…`);
      const items = await search(g, `${year}-${window_[0]}`, `${year}-${window_[1]}`);
      log(`  ${items.length} kandidat`);
      const { img, count, used } = await composite(g, items, maxScenes, pool, log);
      const res = await infer(g, img, count, log);
      if (mask) for (let i = 0; i < mask.length; i++) if (!mask[i]) res.cls[i] = 255;
      layers.set(year, { year, ...res, bands: img.map((b) => half(g, b, 255 / (BAND_MAX * 1e4))), clear: half(g, count, 1), rgbUrl: rgbUrl(g, img) });
      let n = 0, sumConf = 0, low = 0, clear = 0;
      for (let i = 0; i < res.cls.length; i++) { clear += count[i]; if (res.cls[i] < 255) { n++; sumConf += res.conf[i] / 255; low += res.conf[i] < 153 ? 1 : 0; } }
      per.push({ year, areas_ha: areas(res.cls, ha), valid_pct: (100 * n) / res.cls.length, mean_clear_obs: clear / res.cls.length,
        mean_confidence: sumConf / (n || 1), low_confidence_pct: (100 * low) / (n || 1), indices: {},
        scenes: used.map((u) => ({ id: u.it.id, datetime: u.it.properties.datetime, clear: +u.clear.toFixed(3), cloud: u.it.properties["eo:cloud_cover"], platform: u.it.properties.platform })) });
    }
  } finally { pool.destroy(); }
  const center: [number, number] = [(g.corners[0][0] + g.corners[1][0]) / 2, lat];
  return { id: "aoi", name: `AOI ${center[1].toFixed(3)}, ${center[0].toFixed(3)}`, center, grid: g, years, source: "live", perYear: per, load: async (y) => layers.get(y)! };
}

/** Outer rings from GeoJSON or KML text. */
export function parseRings(name: string, text: string): [number, number][][] {
  if (/\.kml$/i.test(name)) {
    const doc = new DOMParser().parseFromString(text, "text/xml");
    return [...doc.getElementsByTagName("coordinates")].map((e) => e.textContent!.trim().split(/\s+/).map((p) => p.split(",").slice(0, 2).map(Number) as [number, number])).filter((r) => r.length > 3);
  }
  const out: [number, number][][] = [];
  const walk = (o: any) => {
    if (!o) return;
    if (o.type === "FeatureCollection") o.features.forEach(walk);
    else if (o.type === "Feature") walk(o.geometry);
    else if (o.type === "Polygon") out.push(o.coordinates[0]);
    else if (o.type === "MultiPolygon") o.coordinates.forEach((p: any) => out.push(p[0]));
  };
  walk(JSON.parse(text));
  return out;
}

export const insideRings = (rings: [number, number][][]) => (x: number, y: number) => rings.some((r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
});
