"use client";
import { useContext, useEffect, useState } from "react";
import { json } from "../lib/data";
import type { ClassDef, Dataset } from "../lib/types";
import { fmt } from "./ChangePanel";
import Chart from "./Chart";
import { cname, LangCtx, useT } from "./i18n";

export type Thermal = { colour_stops: [number, number[]][]; trend: { slope_c_per_year: number; ci95: number[]; kendall_p: number; n: number } | null;
  years: { year: number; suhi_median: number | null; suhi_q25: number | null; suhi_q75: number | null; suhi_scenes: number; scenes_used: number; scenes_found: number;
    class_anomaly: (number | null)[]; built_fraction_bins: { lo: number; hi: number; n: number; anomaly: number | null }[]; r_ndvi: number | null; r_ndbi: number | null;
    mean_clear_obs: number; sigma_k: number | null; scenes: { datetime: string; platform: string; suhi: number | null }[] }[] };

export function useThermal(ds: Dataset | null) {
  const [d, setD] = useState<{ id: string; data: Thermal | false } | null>(null);
  useEffect(() => {
    if (!ds) return;
    if (ds.source !== "precomputed") return setD({ id: ds.id, data: false });
    let on = true;
    json<Thermal>(`/data/${ds.id}/thermal.json`).then((x) => on && setD({ id: ds.id, data: x })).catch(() => on && setD({ id: ds.id, data: false }));
    return () => { on = false; };
  }, [ds]);
  return ds && d?.id === ds.id ? d.data : null;
}

export default function ThermalPanel({ ds, classes, data, year, showing, onShow }:
  { ds: Dataset; classes: ClassDef[]; data: Thermal | false | null; year: number; showing: boolean; onShow: () => void }) {
  const t = useT(), lang = useContext(LangCtx);
  if (data === null) return <p>…</p>;
  if (!data) return <p className="muted">{t("Suhu permukaan sudah dihitung hanya untuk lima studi kasus (pipeline Python).", "Surface temperature has been computed only for the five case studies (Python pipeline).")}</p>;
  const y = data.years.find((v) => v.year === year);
  const tr = data.trend;
  return (<div>
    <h2>{t("Suhu permukaan (Landsat 8/9)", "Land surface temperature (Landsat 8/9)")} {year}</h2>
    <p className="muted text-xs">{t("Suhu radiometrik permukaan sekitar pukul 10.00 waktu setempat, BUKAN suhu udara. Asli ~100 m, disajikan pada grid 30 m. Intensitas pulau panas (SUHI) = rerata area terbangun dikurangi rerata vegetasi pada citra yang sama, lalu median antar citra.",
      "Radiometric surface temperature around 10:00 local time, NOT air temperature. ~100 m native, on a 30 m grid. Surface urban heat island intensity (SUHI) = built-up mean minus vegetation mean in the same image, then the median across images.")}</p>
    <button className={`btn ${showing ? "on" : ""}`} onClick={onShow}>{t("Peta anomali suhu", "Temperature anomaly map")}</button>
    {y && <>
      <p><b>SUHI {y.suhi_median === null ? "–" : `${fmt(y.suhi_median, 1)} °C`}</b> {y.suhi_q25 !== null && <span className="muted">(IQR {fmt(y.suhi_q25, 1)}–{fmt(y.suhi_q75!, 1)})</span>}<br />
        <span className="muted text-xs">{y.suhi_scenes} {t("citra", "images")} ({y.scenes_used}/{y.scenes_found} {t("dipakai", "used")}) · {t("ketidakpastian suhu per piksel", "per-pixel temperature uncertainty")} ±{y.sigma_k === null ? "–" : fmt(y.sigma_k, 1)} K</span></p>
      {y.suhi_scenes < 5 && <p role="alert" className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t("Kurang dari 5 citra: angka tahun ini lemah.", "Fewer than 5 images: this year's value is weak.")}</p>}
      <table><thead><tr><th>{t("Kelas", "Class")}</th><th>{t("Anomali vs vegetasi °C", "Anomaly vs vegetation °C")}</th></tr></thead>
        <tbody>{classes.filter((c) => y.class_anomaly[c.id] !== null).map((c) => <tr key={c.id}><td>{cname(lang, c)}</td><td>{fmt(y.class_anomaly[c.id]!, 1)}</td></tr>)}</tbody></table>
      <h2>{t("Permukaan kedap vs suhu", "Impervious fraction vs temperature")}</h2>
      <Chart height={150} option={{ grid: { left: 36, right: 8, top: 16, bottom: 22 }, tooltip: {}, xAxis: { type: "category", data: y.built_fraction_bins.map((b) => `${b.lo * 100}–${b.hi * 100}%`) }, yAxis: { type: "value", name: "°C" }, series: [{ type: "bar", data: y.built_fraction_bins.map((b) => (b.anomaly === null ? null : +b.anomaly.toFixed(2))) }] }} />
      <p className="text-xs muted">{t("Korelasi piksel (tanpa air)", "Pixel correlation (water excluded)")}: NDVI r={y.r_ndvi === null ? "–" : fmt(y.r_ndvi, 2)}, NDBI r={y.r_ndbi === null ? "–" : fmt(y.r_ndbi, 2)}. {t("Korelasi bukan sebab-akibat.", "Correlation is not causation.")}</p>
    </>}
    <h2>{t("Tren SUHI", "SUHI trend")}</h2>
    <Chart height={170} option={{ tooltip: { trigger: "axis" }, grid: { left: 36, right: 8, top: 16, bottom: 22 }, xAxis: { type: "category", data: data.years.map((v) => v.year) }, yAxis: { type: "value", name: "°C", scale: true },
      series: [{ name: "Q25", type: "line", data: data.years.map((v) => v.suhi_q25 && +v.suhi_q25.toFixed(2)), lineStyle: { type: "dashed", opacity: 0.6 }, symbol: "none" },
        { name: "SUHI", type: "line", data: data.years.map((v) => v.suhi_median && +v.suhi_median.toFixed(2)) },
        { name: "Q75", type: "line", data: data.years.map((v) => v.suhi_q75 && +v.suhi_q75.toFixed(2)), lineStyle: { type: "dashed", opacity: 0.6 }, symbol: "none" }] }} />
    <table><thead><tr><th>{t("Tahun", "Year")}</th><th>SUHI °C</th><th>n</th></tr></thead><tbody>{data.years.map((v) => <tr key={v.year}><td>{v.year}</td><td>{v.suhi_median === null ? "–" : fmt(v.suhi_median, 1)}</td><td>{v.suhi_scenes}</td></tr>)}</tbody></table>
    {tr && <p className="text-xs">Theil–Sen {fmt(tr.slope_c_per_year, 2)} °C/{t("tahun", "year")} (95% {fmt(tr.ci95[0], 2)} … {fmt(tr.ci95[1], 2)}), Mann–Kendall p={fmt(tr.kendall_p, 3)}, n={tr.n}.
      <span className="muted"> {t("Deret 8 tahun terlalu pendek untuk tren iklim; jumlah citra, Landsat 9 (sejak 2021/22), dan perubahan peta kelas ikut memengaruhi.", "8 years is too short for a climate trend; image counts, Landsat 9 (since 2021/22) and class-map changes also contribute.")}</span></p>}
    {ds.id === "dieng" && <p className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t("Dieng bergunung: beda ketinggian ikut menentukan selisih suhu, sehingga ini bukan efek perkotaan murni.", "Dieng is mountainous: elevation differences drive part of the contrast, so this is not a pure urban effect.")}</p>}
  </div>);
}
