import { useEffect, useState } from "react";
import { json } from "./data";
import type { Dataset } from "./types";

/** Precomputed per-case-study file; null while loading, false when this area has none. */
export function useCaseJson<T>(ds: Dataset, name: string): T | false | null {
  const [d, setD] = useState<{ key: string; data: T | false } | null>(null);
  const key = `${ds.id}/${name}`;
  useEffect(() => {
    if (ds.source !== "precomputed") return setD({ key, data: false });
    let on = true;
    json<T>(`/data/${key}`).then((x) => on && setD({ key, data: x })).catch(() => on && setD({ key, data: false }));
    return () => { on = false; };
  }, [key, ds.source]);
  return d?.key === key ? d.data : null;
}
