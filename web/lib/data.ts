import type { ClassDef, Dataset, YearLayer } from "./types";

export async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

/** Decode a data PNG without any colour management, so byte values are exact. */
async function pixels(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
  return [0, 1, 2].map((c) => {
    const out = new Uint8Array(bmp.width * bmp.height);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + c];
    return out;
  });
}

export async function loadDataset(id: string): Promise<Dataset> {
  const m = await json<any>(`/data/${id}/meta.json`);
  const cache = new Map<number, Promise<YearLayer>>();
  return {
    id, name: m.name, center: m.center, grid: m.grid, years: m.years, source: "precomputed", perYear: m.per_year,
    load(year) {
      if (!cache.has(year)) {
        const base = `/data/${id}/${year}`;
        cache.set(year, Promise.all([`${base}_map.png`, `${base}_b1.png`, `${base}_b2.png`, `${base}_b3.png`].map(pixels))
          .then(([map, b1, b2, b3]) => ({ year, cls: map[0], conf: map[1], dis: map[2],
            bands: [...b1, ...b2, b3[0], b3[1]], clear: b3[2], rgbUrl: `${base}_rgb.webp` })));
      }
      return cache.get(year)!;
    },
  };
}

export const loadClasses = () => json<ClassDef[]>("/data/classes.json");
