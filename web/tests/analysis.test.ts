import { test } from "node:test";
import assert from "node:assert/strict";
import { areas, changeMask, INDICES, pixelHa, stratifiedEstimate, transitions } from "../lib/analysis.ts";

const u8 = (a: number[]) => Uint8Array.from(a);
test("Web Mercator pixel area is corrected by latitude", () => {
  assert.ok(Math.abs(pixelHa(20, 60) - 0.0100336) < 1e-7);
  assert.ok(Math.abs(pixelHa(10, 0) - 0.01 * (1 - 0.00669437999)) < 1e-10);
});
test("areas ignore nodata", () => assert.deepEqual(areas(u8([0, 0, 4, 255]), 2).slice(0, 5), [4, 0, 0, 0, 2]));
test("change requires confidence and persistence", () => {
  const base = { a: u8([0, 0, 0]), b: u8([4, 4, 0]), confA: u8([255, 100, 255]), confB: u8([255, 255, 255]), threshold: 0.6 };
  assert.deepEqual([...changeMask(base)], [1, 0, 0]);
  assert.deepEqual([...changeMask({ ...base, a2: u8([1, 0, 0]) })], [0, 0, 0]);
  assert.equal(transitions(base.a, base.b, 1)[0][4], 2);
});
test("NDVI", () => assert.ok(Math.abs(INDICES.NDVI.f([0, 0, 0.1, 0, 0.5, 0, 0, 0]) - 2 / 3) < 1e-9));
test("stratified estimator: a perfect map keeps mapped areas", () => {
  const s = [0, 0, 0, 4, 4, 4].map((c) => ({ map: c, ref: c }));
  const e = stratifiedEstimate(s, [100, 0, 0, 0, 50, 0, 0, 0, 0]);
  assert.equal(e.oa, 1);
  assert.equal(e.area[0].ha, 100);
  assert.equal(e.area[4].ha, 50);
});
