export type ClassDef = { id: number; color: string; en: string; id_: string };
export type WebGrid = { width: number; height: number; res: number; corners: [number, number][] };
/** One observation period on the web grid. cls 255 = no clear observation. Bands are at half resolution (20 m). */
export type YearLayer = {
  year: number; cls: Uint8Array; conf: Uint8Array; dis: Uint8Array;
  bands: Uint8Array[]; clear: Uint8Array; rgbUrl: string;
};
export type Scene = { id: string; datetime: string; clear: number; cloud: number; platform: string };
export type PerYear = {
  year: number; areas_ha: number[]; valid_pct: number; mean_clear_obs: number; mean_confidence: number;
  low_confidence_pct: number; indices: Record<string, number>; scenes: Scene[];
};
export type Dataset = {
  id: string; name: string; center: [number, number]; grid: WebGrid; years: number[];
  source: "precomputed" | "live"; perYear: PerYear[];
  load: (year: number) => Promise<YearLayer>;
};
