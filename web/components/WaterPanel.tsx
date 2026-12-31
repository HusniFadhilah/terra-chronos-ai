"use client";
import { useEffect, useState } from "react";
import type { Dataset } from "../lib/types";
import { useCaseJson } from "../lib/useCaseJson";
import { fmt } from "./ChangePanel";
import Chart from "./Chart";
import { useT } from "./i18n";

type Season = { window: string[]; median_water_found: number | null; scenes: { date: string; water_found: number | null; land_as_water: number | null }[]; skipped: { date: string; reason: string }[] };
export type Water = { source: string; method: string; thresholds: { db: number; permanent: number; sometimes: number; wet_excess: number };
  years: { year: number; wet: Season; dry: Season; area_ha: { permanent: number; sometimes: number; wet_season: number; unknown: number }; new_since_first_ha: number; gone_since_first_ha: number }[] };

export default function WaterPanel({ ds, year, onLayers }: { ds: Dataset; year: number; onLayers: (overlay: string | null, lines: null) => void }) {
  const t = useT(), d = useCaseJson<Water>(ds, "water.json");
  const [show, setShow] = useState(true);
  useEffect(() => {
    onLayers(d && show ? `/data/${ds.id}/${year}_water.webp` : null, null);
    return () => onLayers(null, null);
  }, [d, show, year, ds.id, onLayers]);
  if (d === null) return <p>…</p>;
  if (!d) return <p className="muted">{t("Genangan radar dihitung hanya untuk studi kasus dataran rendah: Semarang, Demak, Jakarta.", "Radar water is computed only for the lowland case studies: Semarang, Demak, Jakarta.")}</p>;
  const y = d.years.find((x) => x.year === year) ?? d.years.at(-1)!, a = y.area_ha;
  const rows: [string, string, number][] = [
    ["#2166ac", t("Air permanen", "Permanent water"), a.permanent],
    ["#5ec9d6", t("Kadang tampak air", "Sometimes water-like"), a.sometimes],
    ["#f08c1e", t("Terutama musim hujan", "Mainly in the wet season"), a.wet_season],
  ];
  return (<div>
    <h2>{t("Permukaan mirip air (radar)", "Water-like surface (radar)")} {y.year}</h2>
    <p role="note" className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t("Ini bukan peta banjir terverifikasi. Banjir di antara bangunan sering tidak terlihat radar, sedangkan landasan pacu, jalan lebar, dan lahan basah yang rata bisa tampak seperti air.", "This is not a verified flood map. Floods between buildings are often invisible to radar, while runways, wide roads and smooth wet fields can look like water.")}</p>
    <table><tbody>{rows.map(([c, label, ha]) => <tr key={label}><td><span className="inline-block w-3 h-3 mr-1" style={{ background: c }} />{label}</td><td>{fmt(ha, 0)} ha</td></tr>)}
      <tr><td>{t(`Baru tampak air dibanding ${d.years[0].year}`, `Newly water-like since ${d.years[0].year}`)}</td><td>{fmt(y.new_since_first_ha, 0)} ha</td></tr>
      <tr><td>{t(`Tidak lagi tampak air`, `No longer water-like`)}</td><td>{fmt(y.gone_since_first_ha, 0)} ha</td></tr></tbody></table>
    <label className="block"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> {t("Tampilkan di peta", "Show on map")}</label>
    <Chart height={180} option={{ grid: { left: 46, right: 8, top: 36, bottom: 22 }, tooltip: { trigger: "axis" }, legend: { textStyle: { fontSize: 10 } }, xAxis: { type: "category", data: d.years.map((x) => String(x.year)) }, yAxis: { type: "value", name: "ha" },
      series: [[t("Kadang", "Sometimes"), "sometimes", "#5ec9d6"], [t("Musim hujan", "Wet season"), "wet_season", "#f08c1e"]].map(([name, k, color]) => ({ name, type: "bar", stack: "a", itemStyle: { color }, data: d.years.map((x) => x.area_ha[k as "sometimes"]) })) }} />
    <h2>{t("Citra radar yang dipakai", "Radar images used")}</h2>
    <table><thead><tr><th>{t("Musim", "Season")}</th><th>{t("Periode", "Window")}</th><th>{t("Dipakai", "Used")}</th><th>{t("Dilewati", "Skipped")}</th><th>{t("Air optik terdeteksi", "Optical water found")}</th></tr></thead><tbody>
      {([["wet", t("Hujan", "Wet")], ["dry", t("Kemarau", "Dry")]] as const).map(([k, label]) => <tr key={k}><td>{label}</td><td>{y[k].window[0]} – {y[k].window[1]}</td><td>{y[k].scenes.length}</td><td>{y[k].skipped.length}</td><td>{y[k].median_water_found === null ? "–" : `${fmt(y[k].median_water_found! * 100)}%`}</td></tr>)}</tbody></table>
    {Math.min(y.wet.scenes.length, y.dry.scenes.length) < 8 && <p className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t("Citra pada salah satu musim sedikit; angka tahun ini kurang andal.", "Few images in one season; this year's figures are less reliable.")}</p>}
    <p className="muted text-xs">{d.source}. {t(`Ambang tetap ${d.thresholds.db} dB (VV). Luas tidak menghitung laut terbuka.`, `Fixed ${d.thresholds.db} dB VV threshold. Areas exclude the open sea.`)}</p>
    <a href={`/downloads/${ds.id}/radar_water_${y.year}.tif`} download>radar_water_{y.year}.tif</a>
  </div>);
}
