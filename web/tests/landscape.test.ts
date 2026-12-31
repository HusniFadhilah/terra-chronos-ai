import assert from "node:assert/strict";
import { test } from "node:test";
import { stratifiedEstimate } from "../lib/analysis.ts";
import { fromGeoJSON, toGeoJSON } from "../lib/field.ts";
import { coreMask, metrics, patches, sieve } from "../lib/landscape.ts";
import { niceLength } from "../lib/mapexport.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("patches use 8-connectivity and skip nodata", () => {
  // diagonal pixels of class 0 join into one patch; 255 is nodata
  const c = Uint8Array.from([0, 1, 1, 0, 1, 255, 1, 1, 0]);
  const p = patches(c, 3, 3);
  assert.equal(p.size.filter((_, i) => p.cls[i] === 0).length, 2); // {0 and 3} and {8}
  assert.equal(p.label[5], -1);
});

test("metrics of a two-half landscape match hand calculation", () => {
  // 4x4: left two columns class 0, right two class 4; 1 ha pixels, 100 m side
  const c = Uint8Array.from({ length: 16 }, (_, i) => (i % 4 < 2 ? 0 : 4));
  const m = metrics(c, 4, 4, 1, 100, { edgeDepth: 1 });
  assert.equal(m.landscape.np, 2);
  close(m.landscape.totalHa, 16);
  close(m.landscape.edgeDensity, (4 * 100) / 16); // 4 pixel edges between halves
  close(m.landscape.shdi, Math.log(2));
  const a = m.classes[0];
  close(a.lpi, 50); close(a.meffHa, 64 / 16); close(a.coreHa, 4); close(a.corePct, 50); // column 0 is core
  // adjacency: per class 20 like joins (double counted), 4 unlike
  const like = 20 / 24, q = 0.5 * like, u = 0.5 * (1 - like);
  close(m.landscape.contagion!, 100 * (1 + (2 * (q * Math.log(q) + u * Math.log(u))) / (2 * Math.log(2))));
});

test("minimum mapping unit merges small patches into the neighbouring class", () => {
  const c = new Uint8Array(25).fill(3);
  c[12] = 6;
  assert.equal(sieve(c, 5, 5, 2)[12], 3);
  assert.equal(sieve(c, 5, 5, 1)[12], 6);
  assert.equal(metrics(c, 5, 5, 1, 100, { mmu: 2 }).classes.length, 1);
});

test("core area shrinks with edge depth; raster border is not an edge", () => {
  const c = Uint8Array.from({ length: 49 }, (_, i) => (i === 0 ? 1 : 0));
  const n = (d: number) => coreMask(c, 7, 7, d).reduce((s, v, i) => s + (c[i] === 0 ? v : 0), 0);
  assert.equal(n(0), 48); assert.equal(n(1), 45); assert.equal(n(2), 40);
  assert.equal(coreMask(new Uint8Array(9), 3, 3, 3).reduce((a, b) => a + b, 0), 9);
});

test("stratified estimator: area adjustment, users and producers accuracy", () => {
  // strata: class0 = 90 ha (10 samples, 8 right), class1 = 10 ha (10 samples, 10 right)
  const s = [...Array(8).fill({ map: 0, ref: 0 }), ...Array(2).fill({ map: 0, ref: 1 }), ...Array(10).fill({ map: 1, ref: 1 })];
  const r = stratifiedEstimate(s, [90, 10, 0, 0, 0, 0, 0, 0, 0]);
  close(r.oa, 0.9 * 0.8 + 0.1);
  close(r.area[0].ha, 72); close(r.area[1].ha, 28);
  close(r.area[1].ci95, 1.96 * Math.sqrt((0.81 * 0.2 * 0.8) / 9) * 100);
  close(r.users[0]!, 0.8); close(r.users[1]!, 1);
  close(r.producers[0]!, 1); close(r.producers[1]!, 0.1 / 0.28);
});

test("field GeoJSON round trip keeps points and rejects invalid rows", () => {
  const row = { id: "a", dataset: "x", lon: 110.4, lat: -7, accuracyM: 5, source: "gps" as const, label: 4, confidence: "high" as const, notes: "n", observedAt: "2026-12-31T00:00:00Z" };
  const g = toGeoJSON([row], ["0", "1", "2", "3", "built"]);
  g.features.push({ type: "Feature", geometry: { type: "Point", coordinates: [500, 0] }, properties: { label: 1 } } as never);
  g.features.push({ type: "Feature", geometry: { type: "Point", coordinates: [110, -7] }, properties: { label: 99 } } as never);
  const back = fromGeoJSON(JSON.stringify(g), "y");
  assert.equal(back.length, 1);
  assert.equal(back[0].dataset, "y"); assert.equal(back[0].lon, 110.4); assert.equal(back[0].source, "import");
});

test("scale bar length is a round number", () => {
  assert.equal(niceLength(2600), 2000); assert.equal(niceLength(999), 500); assert.equal(niceLength(1200), 1000);
});
