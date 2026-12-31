import type { WebGrid } from "./types";

const R = 6378137;
export const toMerc = (lon: number, lat: number) => [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
export const fromMerc = (x: number, y: number) => [(x / R) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI)];

/** Pixel index for lon/lat, or -1 outside the grid. */
export function pixelAt(g: WebGrid, lon: number, lat: number) {
  const [x0, y0] = toMerc(g.corners[0][0], g.corners[0][1]);
  const [x, y] = toMerc(lon, lat);
  const c = Math.floor((x - x0) / g.res), r = Math.floor((y0 - y) / g.res);
  return c < 0 || r < 0 || c >= g.width || r >= g.height ? -1 : r * g.width + c;
}

export function haversine(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

/** Spherical polygon area in hectares. */
export function ringHa(ring: [number, number][]) {
  const rad = Math.PI / 180;
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    s += (b[0] - a[0]) * rad * (2 + Math.sin(a[1] * rad) + Math.sin(b[1] * rad));
  }
  return Math.abs((s * 6371008.8 ** 2) / 2) / 1e4;
}
