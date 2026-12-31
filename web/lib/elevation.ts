import { haversine } from "./geo";

const cache = new Map<string, Promise<Uint8ClampedArray>>();
const Z = 12;
function tile(x: number, y: number) {
  const k = `${x}/${y}`;
  if (!cache.has(k)) cache.set(k, fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)
    .then((r) => r.blob()).then((b) => createImageBitmap(b, { colorSpaceConversion: "none" })).then((bmp) => {
      const c = new OffscreenCanvas(256, 256).getContext("2d")!;
      c.drawImage(bmp, 0, 0);
      return c.getImageData(0, 0, 256, 256).data;
    }));
  return cache.get(k)!;
}
export async function elevation(lon: number, lat: number) {
  const n = 2 ** Z, r = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n, fy = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  const d = await tile(Math.floor(fx), Math.floor(fy));
  const i = (Math.floor((fy % 1) * 256) * 256 + Math.floor((fx % 1) * 256)) * 4;
  return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
}
export async function profile(line: [number, number][], steps = 120) {
  const seg = line.slice(1).map((p, i) => haversine(line[i], p));
  const total = seg.reduce((a, b) => a + b, 0);
  const out: [number, number][] = [];
  for (let s = 0; s <= steps; s++) {
    let d = (s / steps) * total, i = 0;
    while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
    const f = seg[i] ? d / seg[i] : 0;
    const e = await elevation(line[i][0] + f * (line[i + 1][0] - line[i][0]), line[i][1] + f * (line[i + 1][1] - line[i][1]));
    out.push([+((s / steps) * total / 1000).toFixed(3), +e.toFixed(1)]);
  }
  return out;
}
