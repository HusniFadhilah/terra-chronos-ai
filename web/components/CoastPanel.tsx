"use client";
import { useEffect, useState } from "react";
import type { Dataset } from "../lib/types";
import { useCaseJson } from "../lib/useCaseJson";
import { fmt } from "./ChangePanel";
import Chart from "./Chart";
import { useT } from "./i18n";

type Transect = { id: number; line: [number, number][]; seaward_m: number[]; net_m: number; rate_m_per_year: number; r2: number; status: "advance" | "retreat" | "stable"; engineered: boolean };
export type Coast = { years: number[]; significant_m: number; transect_spacing_m: number; method: string; note: { id: string; en: string } | null;
  summary: { transects: number; retreat: number; advance: number; stable: number; advance_engineered: number; median_net_m: number | null;
    lost_ha: number; gained_ha: number; enclosed_ha: number; opened_ha: number; gained_built_bare_ha: number; gained_vegetated_ha: number };
  transects: Transect[]; shorelines: GeoJSON.FeatureCollection };

const YEAR_COLOURS = ["#ffffb2", "#fed976", "#feb24c", "#fd8d3c", "#fc4e2a", "#e31a1c", "#bd0026", "#ff3bd4"];
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export default function CoastPanel({ ds, onLayers, onGoto }: { ds: Dataset; onLayers: (overlay: string | null, lines: GeoJSON.FeatureCollection | null) => void; onGoto: (p: [number, number]) => void }) {
  const t = useT(), d = useCaseJson<Coast>(ds, "coast.json");
  const [change, setChange] = useState(true), [lines, setLines] = useState(true);
  useEffect(() => {
    if (!d) return onLayers(null, null);
    onLayers(change ? `/data/${ds.id}/coast_change.webp` : null, lines ? { type: "FeatureCollection",
      features: d.shorelines.features.filter((f) => [d.years[0], d.years.at(-1)].includes(f.properties!.year))
        .map((f) => ({ ...f, properties: { ...f.properties, color: YEAR_COLOURS[d.years.indexOf(f.properties!.year)] } })) } : null);
    return () => onLayers(null, null);
  }, [d, change, lines, ds.id, onLayers]);
  if (d === null) return <p>…</p>;
  if (!d) return <p className="muted">{t("Garis pantai dihitung hanya untuk studi kasus pesisir utara: Semarang, Demak, Jakarta.", "Shoreline change is computed only for the north-coast case studies: Semarang, Demak, Jakarta.")}</p>;
  const s = d.summary, y0 = d.years[0], y1 = d.years.at(-1)!;
  const series = d.years.map((_, i) => median(d.transects.filter((x) => !x.engineered).map((x) => x.seaward_m[i])));
  const rows: [string, string, number, string][] = [
    ["#e13c32", t("Daratan hilang jadi laut", "Land lost to the sea"), s.lost_ha, ""],
    ["#3cbe6e", t("Laut jadi daratan", "Sea turned into land"), s.gained_ha, t(`terbangun/terbuka ${fmt(s.gained_built_bare_ha, 1)}, bervegetasi ${fmt(s.gained_vegetated_ha, 1)}`, `built/bare ${fmt(s.gained_built_bare_ha, 1)}, vegetated ${fmt(s.gained_vegetated_ha, 1)}`)],
    ["#e8b428", t("Perairan terkurung (tanggul/beting)", "Water cut off from the sea"), s.enclosed_ha, t("masih air, bukan daratan", "still water, not land")],
    ["#b45ac8", t("Tambak/kolam terbuka ke laut", "Ponds opened to the sea"), s.opened_ha, ""],
  ];
  return (<div>
    <h2>{t("Garis pantai", "Shoreline")} {y0}–{y1}</h2>
    {d.note && <p role="note" className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t(d.note.id, d.note.en)}</p>}
    <table><tbody>{rows.map(([c, label, ha, extra]) => <tr key={label}><td><span className="inline-block w-3 h-3 mr-1" style={{ background: c }} />{label}{extra && <div className="muted text-xs">{extra}</div>}</td><td>{fmt(ha, 1)} ha</td></tr>)}</tbody></table>
    <label className="block"><input type="checkbox" checked={change} onChange={(e) => setChange(e.target.checked)} /> {t("Tampilkan area berubah", "Show changed areas")}</label>
    <label className="block"><input type="checkbox" checked={lines} onChange={(e) => setLines(e.target.checked)} /> {t("Tampilkan garis pantai", "Show shorelines")} <span style={{ color: YEAR_COLOURS[0] }}>━</span> {y0} <span style={{ color: YEAR_COLOURS[7] }}>━</span> {y1}</label>
    <h2>{t("Transek utara–selatan", "North–south transects")}</h2>
    <p>{s.transects} {t(`transek tiap ${d.transect_spacing_m} m`, `transects every ${d.transect_spacing_m} m`)}: <b>{s.retreat}</b> {t("mundur", "retreating")}, <b>{s.advance}</b> {t("maju", "advancing")} ({s.advance_engineered} {t("karena tanggul/timbunan", "onto embankment or fill")}), <b>{s.stable}</b> {t(`stabil (< ${d.significant_m} m)`, `stable (< ${d.significant_m} m)`)}.</p>
    <p className="muted text-xs">{t("Median pergeseran tanpa transek tanggul/timbunan", "Median movement excluding embankment transects")}: {s.median_net_m === null ? "–" : `${fmt(s.median_net_m)} m`}</p>
    <Chart height={160} option={{ grid: { left: 46, right: 8, top: 16, bottom: 22 }, tooltip: { trigger: "axis" }, xAxis: { type: "category", data: d.years.map(String) }, yAxis: { type: "value", name: "m", scale: true }, series: [{ type: "line", data: series.map((v) => +(v - series[0]).toFixed(1)) }] }} />
    <p className="muted text-xs">{t("Posisi median terhadap tahun awal; positif = ke arah laut.", "Median position relative to the first year; positive = seaward.")}</p>
    <h2>{t("Kemunduran terbesar", "Largest retreats")}</h2>
    <table><thead><tr><th>#</th><th>m</th><th>m/{t("th", "yr")}</th><th>R²</th><th></th></tr></thead><tbody>
      {[...d.transects].filter((x) => x.status === "retreat").sort((a, b) => a.net_m - b.net_m).slice(0, 8).map((x) => <tr key={x.id}><td>{x.id}</td><td>{fmt(x.net_m)}</td><td>{fmt(x.rate_m_per_year, 1)}</td><td>{fmt(x.r2, 2)}</td>
        <td><button className="btn" onClick={() => onGoto(x.line[0])}>{t("Lihat", "Go")}</button></td></tr>)}</tbody></table>
    <p className="muted text-xs">{t("Dari komposit median optik (MNDWI), bukan garis pantai pada satu muka air. Pasang surut hanya sebagian terata-ratakan dan belum dikoreksi. Belum dicek di lapangan.", "From optical median composites (MNDWI), not a shoreline at one water level. Tide is only partly averaged out and not corrected. Not field-checked.")}</p>
    <a href={`/downloads/${ds.id}/shorelines.geojson`} download>shorelines.geojson</a>
  </div>);
}
