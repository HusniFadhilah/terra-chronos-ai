/** Field observations kept on the device (IndexedDB). Nothing is uploaded anywhere. */
export type FieldRecord = {
  id: string; dataset: string; lon: number; lat: number; accuracyM: number | null; source: "gps" | "map" | "import";
  label: number; confidence: "high" | "medium" | "low"; notes: string; observedAt: string; photo?: string;
};

function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open("terra-field", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("obs", { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction("obs", mode), r = fn(tx.objectStore("obs"));
    tx.oncomplete = () => { d.close(); ok(r.result); };
    tx.onerror = tx.onabort = () => { d.close(); no(tx.error); };
  });
}
export const allRecords = () => run<FieldRecord[]>("readonly", (s) => s.getAll());
export const putRecord = (r: FieldRecord) => run("readwrite", (s) => s.put(r));
export const deleteRecord = (id: string) => run("readwrite", (s) => s.delete(id));

export const toGeoJSON = (rows: FieldRecord[], names: string[]) => ({
  type: "FeatureCollection",
  features: rows.map(({ lon, lat, ...p }) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] },
    properties: { ...p, label_name: names[p.label] } })),
});

/** Accepts our export, or any Point GeoJSON with a numeric `label` (class id 0..8). Invalid rows are skipped. */
export function fromGeoJSON(text: string, dataset: string): FieldRecord[] {
  const g = JSON.parse(text);
  return (g.features ?? []).flatMap((f: any, i: number): FieldRecord[] => {
    const c = f?.geometry?.coordinates, p = f?.properties ?? {}, label = Number(p.label);
    if (f?.geometry?.type !== "Point" || !Array.isArray(c) || !Number.isFinite(+c[0]) || !Number.isFinite(+c[1])
      || Math.abs(+c[0]) > 180 || Math.abs(+c[1]) > 90 || !Number.isInteger(label) || label < 0 || label > 8) return [];
    const photo = typeof p.photo === "string" && p.photo.startsWith("data:image/") ? p.photo : undefined;
    return [{ id: String(p.id ?? `import-${Date.now()}-${i}`), dataset, lon: +c[0], lat: +c[1], accuracyM: p.accuracyM ?? null,
      source: "import", label, confidence: ["high", "medium", "low"].includes(p.confidence) ? p.confidence : "medium",
      notes: String(p.notes ?? "").slice(0, 2000), observedAt: String(p.observedAt ?? ""), photo }];
  });
}

/** Downscale a photo so it can be stored locally. Re-encoding also drops EXIF metadata. */
export async function shrink(file: File, max = 1024): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
  return cv.toDataURL("image/jpeg", 0.8);
}
