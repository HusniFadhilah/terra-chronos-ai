import { BAND_MAX, INDICES, N_CLASSES } from "./analysis";
import type { ClassDef, WebGrid, YearLayer } from "./types";

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

export function paint(g: WebGrid, fn: (i: number, x: number, y: number, px: Uint8ClampedArray, o: number) => void) {
  const cv = document.createElement("canvas");
  cv.width = g.width; cv.height = g.height;
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(g.width, g.height);
  for (let y = 0, i = 0; y < g.height; y++) for (let x = 0; x < g.width; x++, i++) fn(i, x, y, img.data, i * 4);
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL("image/png");
}

/** Diagonal hatch marks low-confidence pixels. */
const hatch = (x: number, y: number) => ((x + y) % 6) < 2;

export function classMap(g: WebGrid, l: YearLayer, classes: ClassDef[], hidden: Set<number>, threshold: number) {
  const col = classes.map((c) => hex(c.color));
  const t = threshold * 255;
  return paint(g, (i, x, y, p, o) => {
    const c = l.cls[i];
    if (c >= N_CLASSES || hidden.has(c)) return;
    const low = l.conf[i] < t;
    const [r, gg, b] = low && hatch(x, y) ? [255, 255, 255] : col[c];
    p[o] = r; p[o + 1] = gg; p[o + 2] = b; p[o + 3] = 255;
  });
}

export function changeMap(g: WebGrid, mask: Uint8Array, b: Uint8Array, classes: ClassDef[], binary: boolean) {
  const col = classes.map((c) => hex(c.color));
  return paint(g, (i, _x, _y, p, o) => {
    if (!mask[i]) return;
    const [r, gg, bb] = binary ? [255, 59, 212] : col[b[i]];
    p[o] = r; p[o + 1] = gg; p[o + 2] = bb; p[o + 3] = 255;
  });
}

/** viridis-like ramp */
const RAMP = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
function ramp(v: number) {
  const s = Math.min(0.9999, Math.max(0, v)) * (RAMP.length - 1), k = Math.floor(s), f = s - k;
  return RAMP[k].map((c, j) => c + f * (RAMP[k + 1][j] - c));
}

export function scalarMap(g: WebGrid, get: (i: number) => number | null, lo: number, hi: number) {
  return paint(g, (i, _x, _y, p, o) => {
    const v = get(i);
    if (v === null) return;
    const [r, gg, b] = ramp((v - lo) / (hi - lo));
    p[o] = r; p[o + 1] = gg; p[o + 2] = b; p[o + 3] = 255;
  });
}

/** Reflectance vector at web-grid pixel i (from the 20 m spectra). */
export function spectrum(g: WebGrid, l: YearLayer, i: number) {
  const x = i % g.width, y = (i / g.width) | 0, hw = g.width >> 1, hh = g.height >> 1;
  const j = Math.min(hh - 1, y >> 1) * hw + Math.min(hw - 1, x >> 1);
  return l.bands.map((b) => (b[j] / 255) * BAND_MAX);
}

export function indexValue(g: WebGrid, l: YearLayer, i: number, name: string) {
  return l.cls[i] >= N_CLASSES ? null : INDICES[name].f(spectrum(g, l, i));
}
