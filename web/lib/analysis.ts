/** Pure functions (unit-tested): areas, transitions, persistence, indices, sampling estimators. */
export const N_CLASSES = 9;
export const BAND_MAX = 0.6; // 8-bit spectra encode reflectance 0..0.6

/** Ground area (ha) of a Web Mercator pixel, corrected for latitude AND the WGS84 ellipsoid. */
export function pixelHa(res: number, lat: number) {
  const r = (lat * Math.PI) / 180, e2 = 0.00669437999;
  const g = res * Math.cos(r);
  return (g * g * (1 - e2)) / (1 - e2 * Math.sin(r) ** 2) ** 2 / 1e4;
}

export function areas(cls: Uint8Array, ha: number) {
  const out = new Array(N_CLASSES).fill(0);
  for (let i = 0; i < cls.length; i++) if (cls[i] < N_CLASSES) out[cls[i]]++;
  return out.map((n) => n * ha);
}

export type Cmp = { a: Uint8Array; b: Uint8Array; confA: Uint8Array; confB: Uint8Array; threshold: number;
  a2?: Uint8Array; b0?: Uint8Array };

/** 1 where the class differs, both dates are confident, and (if given) the neighbouring years agree. */
export function changeMask({ a, b, confA, confB, threshold, a2, b0 }: Cmp) {
  const t = Math.round(threshold * 255);
  const m = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) {
    if (a[i] >= N_CLASSES || b[i] >= N_CLASSES || a[i] === b[i]) continue;
    if (confA[i] < t || confB[i] < t) continue;
    if (a2 && a2[i] !== a[i]) continue;
    if (b0 && b0[i] !== b[i]) continue;
    m[i] = 1;
  }
  return m;
}

export function transitions(a: Uint8Array, b: Uint8Array, ha: number, mask?: Uint8Array) {
  const m = Array.from({ length: N_CLASSES }, () => new Array(N_CLASSES).fill(0));
  for (let i = 0; i < a.length; i++) {
    if (a[i] >= N_CLASSES || b[i] >= N_CLASSES || (mask && !mask[i])) continue;
    m[a[i]][b[i]] += ha;
  }
  return m;
}

export const BANDS = ["B02", "B03", "B04", "B05", "B08", "B8A", "B11", "B12"];
const nd = (a: number, b: number) => (a - b) / (Math.abs(a + b) < 1e-6 ? 1e-6 : a + b);
/** v = [blue, green, red, rededge1, nir, nir08, swir16, swir22] reflectance 0..1 */
export const INDICES: Record<string, { formula: string; bands: string; f: (v: number[]) => number }> = {
  NDVI: { formula: "(NIR−Red)/(NIR+Red)", bands: "B08, B04", f: (v) => nd(v[4], v[2]) },
  EVI: { formula: "2.5(NIR−Red)/(NIR+6Red−7.5Blue+1)", bands: "B08, B04, B02", f: (v) => (2.5 * (v[4] - v[2])) / (v[4] + 6 * v[2] - 7.5 * v[0] + 1) },
  SAVI: { formula: "1.5(NIR−Red)/(NIR+Red+0.5)", bands: "B08, B04", f: (v) => (1.5 * (v[4] - v[2])) / (v[4] + v[2] + 0.5) },
  MSAVI: { formula: "(2NIR+1−√((2NIR+1)²−8(NIR−Red)))/2", bands: "B08, B04", f: (v) => (2 * v[4] + 1 - Math.sqrt(Math.max((2 * v[4] + 1) ** 2 - 8 * (v[4] - v[2]), 0))) / 2 },
  NDBI: { formula: "(SWIR1−NIR)/(SWIR1+NIR)", bands: "B11, B08", f: (v) => nd(v[6], v[4]) },
  UI: { formula: "(SWIR2−NIR)/(SWIR2+NIR)", bands: "B12, B08", f: (v) => nd(v[7], v[4]) },
  BSI: { formula: "((SWIR1+Red)−(NIR+Blue))/((SWIR1+Red)+(NIR+Blue))", bands: "B11, B04, B08, B02", f: (v) => nd(v[6] + v[2], v[4] + v[0]) },
  NDWI: { formula: "(Green−NIR)/(Green+NIR)", bands: "B03, B08", f: (v) => nd(v[1], v[4]) },
  MNDWI: { formula: "(Green−SWIR1)/(Green+SWIR1)", bands: "B03, B11", f: (v) => nd(v[1], v[6]) },
  NDMI: { formula: "(NIR−SWIR1)/(NIR+SWIR1)", bands: "B8A, B11", f: (v) => nd(v[5], v[6]) },
  NBR: { formula: "(NIR−SWIR2)/(NIR+SWIR2); dNBR = sebelum − sesudah", bands: "B8A, B12", f: (v) => nd(v[5], v[7]) },
};

/** Stratified estimator (Olofsson et al. 2014): accuracy and area with 95% CI from labelled samples.
 *  samples: map class and reference class; mapHa: mapped area per class (the strata). */
export function stratifiedEstimate(samples: { map: number; ref: number }[], mapHa: number[]) {
  const n = Array.from({ length: N_CLASSES }, () => new Array(N_CLASSES).fill(0));
  for (const s of samples) n[s.map][s.ref]++;
  const rows = n.map((r) => r.reduce((x, y) => x + y, 0));
  const strata = mapHa.map((h, i) => (rows[i] >= 2 ? h : 0)); // strata need >= 2 samples
  const total = strata.reduce((x, y) => x + y, 0);
  const covered = total / (mapHa.reduce((x, y) => x + y, 0) || 1);
  const W = strata.map((h) => (total ? h / total : 0));
  let oa = 0, varOa = 0;
  for (let i = 0; i < N_CLASSES; i++) {
    if (!W[i]) continue;
    const u = n[i][i] / rows[i];
    oa += W[i] * u;
    varOa += (W[i] ** 2 * u * (1 - u)) / (rows[i] - 1);
  }
  const area = Array.from({ length: N_CLASSES }, (_, k) => {
    let p = 0, v = 0;
    for (let i = 0; i < N_CLASSES; i++) {
      if (!W[i]) continue;
      const q = n[i][k] / rows[i];
      p += W[i] * q;
      v += (W[i] ** 2 * q * (1 - q)) / (rows[i] - 1);
    }
    return { ha: p * total, ci95: 1.96 * Math.sqrt(v) * total };
  });
  // user's (precision) and producer's (recall) accuracy, area-weighted
  const users = Array.from({ length: N_CLASSES }, (_, k) => (rows[k] >= 2 ? n[k][k] / rows[k] : null));
  const producers = Array.from({ length: N_CLASSES }, (_, k) => {
    const ref = area[k].ha / (total || 1);
    return ref > 0 && W[k] ? (W[k] * n[k][k]) / rows[k] / ref : null;
  });
  return { oa, oaCi95: 1.96 * Math.sqrt(varOa), area, coveredAreaFraction: covered, users, producers };
}
