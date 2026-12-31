"use client";
import { useContext, useEffect, useState } from "react";
import { BANDS, INDICES, N_CLASSES } from "../lib/analysis";
import { pixelAt } from "../lib/geo";
import { indexValue, spectrum } from "../lib/render";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import Chart from "./Chart";
import { cname, LangCtx, useT } from "./i18n";

export default function PixelPanel({ ds, classes, points, year }:
  { ds: Dataset; classes: ClassDef[]; points: [number, number][]; year: number }) {
  const t = useT(), lang = useContext(LangCtx);
  const [layers, setLayers] = useState<YearLayer[]>([]);
  useEffect(() => { let on = true; setLayers([]); Promise.all(ds.years.map(ds.load)).then((l) => on && setLayers(l)); return () => { on = false; }; }, [ds]);
  const valid = points.map((p) => ({ p, i: pixelAt(ds.grid, p[0], p[1]) })).filter((v) => v.i >= 0);
  if (!valid.length) return <p className="muted">{t("Klik peta di dalam wilayah analisis. Klik beberapa titik untuk membandingkan (maks. 3).", "Click inside the analysed area. Click several points to compare (max 3).")}</p>;
  if (!layers.length) return <p>{t("Memuat semua tahun…", "Loading all years…")}</p>;
  const last = valid[valid.length - 1];
  const cur = layers[ds.years.indexOf(year)];
  const prev = layers[Math.max(0, ds.years.indexOf(year) - 1)];
  const v = spectrum(ds.grid, cur, last.i);
  const info = (l: YearLayer) => l.cls[last.i] < N_CLASSES ? `${cname(lang, classes[l.cls[last.i]])} (p=${(l.conf[last.i] / 255).toFixed(2)})` : t("tanpa observasi", "no observation");
  const firstChange = layers.findIndex((l, k) => k > 0 && l.cls[last.i] !== layers[k - 1].cls[last.i]);
  const meta = ds.perYear[ds.years.indexOf(year)];
  const profile = (name: string) => ({
    tooltip: { trigger: "axis" as const }, legend: { top: 0, textStyle: { fontSize: 10 } }, grid: { left: 36, right: 8, top: 26, bottom: 22 },
    xAxis: { type: "category" as const, data: ds.years.map(String) }, yAxis: { type: "value" as const, name },
    series: valid.map((pt, k) => ({ name: `${t("Titik", "Point")} ${k + 1}`, type: "line" as const,
      data: layers.map((l) => { const x = indexValue(ds.grid, l, pt.i, name); return x === null ? null : +x.toFixed(3); }) })),
  });
  return (<div>
    <h2>{t("Titik", "Point")} {valid.length}: {last.p[1].toFixed(5)}, {last.p[0].toFixed(5)}</h2>
    <table><tbody>
      <tr><td>{t("Kelas", "Class")} {cur.year}</td><td>{info(cur)}</td></tr>
      <tr><td>{t("Kelas", "Class")} {prev.year}</td><td>{info(prev)}</td></tr>
      <tr><td>{t("Ketidaksepakatan ensemble", "Ensemble disagreement")}</td><td>{Math.round((cur.dis[last.i] / 255) * 100)}%</td></tr>
      <tr><td>{t("Perubahan kelas pertama", "First class change")}</td><td>{firstChange > 0 ? `${ds.years[firstChange - 1]}–${ds.years[firstChange]}` : t("tidak ada", "none")}</td></tr>
      <tr><td>{t("Resolusi asli", "Native resolution")}</td><td>10 m (B05, B8A, B11, B12: 20 m)</td></tr>
      <tr><td>{t("Observasi jernih", "Clear observations")}</td><td>{cur.clear[(Math.floor(Math.floor(last.i / ds.grid.width) / 2)) * (ds.grid.width >> 1) + ((last.i % ds.grid.width) >> 1)]}</td></tr>
      <tr><td>{t("Akuisisi", "Acquisitions")}</td><td>{meta.scenes.map((s) => s.datetime.slice(0, 10)).sort().filter((_, k, a) => k === 0 || k === a.length - 1).join(" – ")}</td></tr>
      <tr><td>{t("Sumber", "Source")}</td><td>Copernicus Sentinel-2 L2A (Element 84)</td></tr>
    </tbody></table>
    <h2>{t("Riwayat kelas", "Class history")}</h2>
    <table><tbody>{layers.map((l) => <tr key={l.year}><td>{l.year}</td><td>{info(l)}</td></tr>)}</tbody></table>
    <h2>{t("Reflektansi komposit", "Composite reflectance")} {cur.year} (20 m)</h2>
    <table><tbody>{BANDS.map((b, k) => <tr key={b}><td>{b}</td><td>{v[k].toFixed(3)}</td></tr>)}</tbody></table>
    {["NDVI", "NDBI", "MNDWI"].map((n) => <div key={n}><h2>{n} <span className="muted">= {INDICES[n].formula}</span></h2><Chart option={profile(n)} height={170} /></div>)}
  </div>);
}
