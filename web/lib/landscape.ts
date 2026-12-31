/** Landscape ecology metrics on a categorical raster (FRAGSTATS definitions). Pure functions, unit-tested.
 *  nodata: any value >= nClasses. Patches use 8-connectivity; edges and adjacencies use 4-neighbours.
 *  The raster boundary is NOT counted as edge. */
export type Patches = { label: Int32Array; size: number[]; cls: number[] };

export function patches(cls: Uint8Array, w: number, h: number, nClasses = 9): Patches {
  const label = new Int32Array(cls.length).fill(-1), size: number[] = [], kind: number[] = [];
  const stack = new Int32Array(cls.length);
  for (let s = 0; s < cls.length; s++) {
    if (label[s] >= 0 || cls[s] >= nClasses) continue;
    const id = size.length, c = cls[s];
    let top = 0, n = 0;
    stack[top++] = s; label[s] = id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      n++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (label[j] < 0 && cls[j] === c) { label[j] = id; stack[top++] = j; }
      }
    }
    size.push(n); kind.push(c);
  }
  return { label, size, cls: kind };
}

/** Minimum mapping unit: patches smaller than mmu pixels take the most common neighbouring class. */
export function sieve(cls: Uint8Array, w: number, h: number, mmu: number, nClasses = 9) {
  let cur = cls;
  for (let pass = 0; pass < 3 && mmu > 1; pass++) {
    const p = patches(cur, w, h, nClasses);
    const votes = new Map<number, number[]>();
    for (let i = 0; i < cur.length; i++) {
      const id = p.label[i];
      if (id < 0 || p.size[id] >= mmu) continue;
      let v = votes.get(id);
      if (!v) votes.set(id, (v = new Array(nClasses).fill(0)));
      const x = i % w, y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && cur[j] < nClasses && p.label[j] !== id) v[cur[j]]++;
    }
    if (!votes.size) break;
    const next = cur.slice();
    for (let i = 0; i < cur.length; i++) {
      const v = votes.get(p.label[i]);
      if (!v) continue;
      let best = -1, n = 0;
      v.forEach((k, c) => { if (k > n) { n = k; best = c; } });
      if (best >= 0) next[i] = best;
    }
    cur = next;
  }
  return cur;
}

/** Core pixels: farther than `depth` pixels (chessboard distance) from any pixel of another class. */
export function coreMask(cls: Uint8Array, w: number, h: number, depth: number, nClasses = 9) {
  const core = new Uint8Array(cls.length);
  for (let i = 0; i < cls.length; i++) core[i] = cls[i] < nClasses ? 1 : 0;
  let frontier: number[] = [];
  const near = (i: number, fn: (j: number) => void) => {
    const x = i % w, y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h) fn(yy * w + xx);
    }
  };
  if (depth < 1) return core;
  for (let i = 0; i < cls.length; i++) {
    if (!core[i]) continue;
    let edge = false;
    near(i, (j) => { if (cls[j] !== cls[i] && cls[j] < nClasses) edge = true; });
    if (edge) frontier.push(i);
  }
  for (const i of frontier) core[i] = 0;
  for (let d = 1; d < depth; d++) {
    const next: number[] = [];
    for (const i of frontier) near(i, (j) => { if (core[j] && cls[j] === cls[i]) { core[j] = 0; next.push(j); } });
    frontier = next;
  }
  return core;
}

export type ClassMetrics = { cls: number; areaHa: number; percent: number; np: number; pdPer100ha: number;
  meanPatchHa: number; lpi: number; edgeDensity: number; coreHa: number; corePct: number; meffHa: number };

export function metrics(cls: Uint8Array, w: number, h: number, pixelHaV: number, pixelSideM: number,
  opts: { edgeDepth?: number; mmu?: number; nClasses?: number } = {}) {
  const k = opts.nClasses ?? 9, depth = opts.edgeDepth ?? 3;
  const c = sieve(cls, w, h, opts.mmu ?? 1, k);
  const p = patches(c, w, h, k), core = coreMask(c, w, h, depth, k);
  const n = new Array(k).fill(0), coreN = new Array(k).fill(0), edges = new Array(k).fill(0);
  const adj = Array.from({ length: k }, () => new Array(k).fill(0));
  let totalEdges = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    if (a >= k) continue;
    n[a]++; if (core[i]) coreN[a]++;
    for (const j of [(i % w) < w - 1 ? i + 1 : -1, i + w < c.length ? i + w : -1]) {
      if (j < 0 || c[j] >= k) continue;
      const b = c[j];
      adj[a][b]++; adj[b][a]++;                 // double-count method
      if (a !== b) { edges[a]++; edges[b]++; totalEdges++; }
    }
  }
  const total = n.reduce((x: number, y: number) => x + y, 0), totalHa = total * pixelHaV;
  const np = new Array(k).fill(0), largest = new Array(k).fill(0), sq = new Array(k).fill(0);
  p.size.forEach((s, id) => { const q = p.cls[id]; np[q]++; largest[q] = Math.max(largest[q], s); sq[q] += (s * pixelHaV) ** 2; });
  const rows: ClassMetrics[] = [];
  for (let q = 0; q < k; q++) {
    if (!n[q]) continue;
    const areaHa = n[q] * pixelHaV;
    rows.push({ cls: q, areaHa, percent: (100 * n[q]) / total, np: np[q], pdPer100ha: (100 * np[q]) / totalHa,
      meanPatchHa: areaHa / np[q], lpi: (100 * largest[q]) / total, edgeDensity: (edges[q] * pixelSideM) / totalHa,
      coreHa: coreN[q] * pixelHaV, corePct: (100 * coreN[q]) / n[q], meffHa: sq[q] / totalHa });
  }
  const shdi = -rows.reduce((s, r) => s + (r.percent / 100) * Math.log(r.percent / 100), 0);
  // contagion (Li & Reynolds 1993): 100 = one aggregated class, towards 0 = fully interspersed
  let sum = 0;
  for (const r of rows) {
    const row = adj[r.cls].reduce((x, y) => x + y, 0);
    for (const g of adj[r.cls]) if (g && row) { const q = (r.percent / 100) * (g / row); sum += q * Math.log(q); }
  }
  const m = rows.length;
  return { classes: rows, landscape: { totalHa, np: p.size.length, edgeDensity: (totalEdges * pixelSideM) / (totalHa || 1),
    shdi, contagion: m > 1 ? 100 * (1 + sum / (2 * Math.log(m))) : null }, labels: p, core, sieved: c };
}
