"use client";
import { useContext, useEffect, useMemo, useState } from "react";
import { N_CLASSES, pixelHa } from "../lib/analysis";
import { metrics } from "../lib/landscape";
import { paint } from "../lib/render";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import { fmt } from "./ChangePanel";
import Chart from "./Chart";
import { download } from "./ExportPanel";
import { cname, LangCtx, useT } from "./i18n";

export default function LandscapePanel({ ds, classes, layer, onOverlay }:
  { ds: Dataset; classes: ClassDef[]; layer: YearLayer | null; onOverlay: (url: string | null) => void }) {
  const t = useT(), lang = useContext(LangCtx);
  const [mmu, setMmu] = useState(5), [depth, setDepth] = useState(3), [focus, setFocus] = useState(0);
  const [series, setSeries] = useState<{ year: number; np: number; core: number; meff: number; area: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const ha = pixelHa(ds.grid.res, ds.center[1]), side = Math.sqrt(ha * 1e4);
  const ok = !!layer && layer.cls.length === ds.grid.width * ds.grid.height;
  const m = useMemo(() => (ok ? metrics(layer!.cls, ds.grid.width, ds.grid.height, ha, side, { mmu, edgeDepth: depth }) : null), [layer, ds, mmu, depth]);
  useEffect(() => { setSeries(null); onOverlay(null); }, [ds, layer, mmu, depth, focus]);
  useEffect(() => () => onOverlay(null), []);
  if (!m) return <p>…</p>;

  const showMap = () => onOverlay(paint(ds.grid, (i, _x, _y, p, o) => {
    if (m.sieved[i] !== focus) return;
    const small = m.labels.size[m.labels.label[i]] * ha < 5;
    const [r, g, b] = m.core[i] ? [17, 119, 51] : small ? [204, 51, 17] : [221, 204, 119];
    p[o] = r; p[o + 1] = g; p[o + 2] = b; p[o + 3] = 255;
  }));

  async function overTime() {
    setBusy(true);
    const out = [];
    for (const year of ds.years) {
      const l = await ds.load(year);
      await new Promise((r) => setTimeout(r));      // keep the page responsive
      const row = metrics(l.cls, ds.grid.width, ds.grid.height, ha, side, { mmu, edgeDepth: depth }).classes.find((c) => c.cls === focus);
      out.push({ year, np: row?.np ?? 0, core: row?.coreHa ?? 0, meff: row?.meffHa ?? 0, area: row?.areaHa ?? 0 });
    }
    setSeries(out); setBusy(false);
  }
  const csv = () => download(`landscape_${ds.id}_${layer!.year}.csv`, ["class,area_ha,percent,patches,patch_density_per_100ha,mean_patch_ha,largest_patch_index_pct,edge_density_m_per_ha,core_ha,core_pct,effective_mesh_ha",
    ...m.classes.map((c) => [`"${classes[c.cls].en}"`, c.areaHa, c.percent, c.np, c.pdPer100ha, c.meanPatchHa, c.lpi, c.edgeDensity, c.coreHa, c.corePct, c.meffHa].join(",")),
    `# mmu_px=${mmu} edge_depth_px=${depth} pixel_side_m=${side.toFixed(2)} shdi=${m.landscape.shdi} contagion=${m.landscape.contagion}`].join("\n"), "text/csv");

  return (<div>
    <h2>{t("Ekologi lanskap", "Landscape ecology")} {layer!.year}</h2>
    <div className="flex flex-wrap gap-2 text-xs">
      <label>{t("Unit pemetaan min", "Minimum mapping unit")} <select className="field" value={mmu} onChange={(e) => setMmu(+e.target.value)}>{[1, 5, 10, 25, 50].map((v) => <option key={v} value={v}>{fmt(v * ha, 2)} ha</option>)}</select></label>
      <label>{t("Kedalaman tepi", "Edge depth")} <select className="field" value={depth} onChange={(e) => setDepth(+e.target.value)}>{[1, 3, 5, 10].map((v) => <option key={v} value={v}>{Math.round(v * side)} m</option>)}</select></label>
    </div>
    <table><tbody>
      <tr><td>{t("Jumlah patch", "Patches")}</td><td>{fmt(m.landscape.np)}</td></tr>
      <tr><td>{t("Kerapatan tepi (m/ha)", "Edge density (m/ha)")}</td><td>{fmt(m.landscape.edgeDensity, 1)}</td></tr>
      <tr><td>Shannon (SHDI)</td><td>{fmt(m.landscape.shdi, 3)}</td></tr>
      <tr><td>Contagion (%)</td><td>{m.landscape.contagion === null ? "–" : fmt(m.landscape.contagion, 1)}</td></tr>
    </tbody></table>
    <div style={{ overflowX: "auto" }}><table><thead><tr><th>{t("Kelas", "Class")}</th><th>NP</th><th>{t("Rerata ha", "Mean ha")}</th><th>LPI %</th><th>ED</th><th>{t("Inti %", "Core %")}</th><th>Meff ha</th></tr></thead>
      <tbody>{m.classes.map((c) => <tr key={c.cls}><td>{cname(lang, classes[c.cls])}</td><td>{fmt(c.np)}</td><td>{fmt(c.meanPatchHa, 1)}</td><td>{fmt(c.lpi, 1)}</td><td>{fmt(c.edgeDensity, 1)}</td><td>{fmt(c.corePct, 1)}</td><td>{fmt(c.meffHa, 1)}</td></tr>)}</tbody></table></div>
    <button className="btn mt-1" onClick={csv}>CSV</button>
    <h2>{t("Fragmentasi satu kelas", "Fragmentation of one class")}</h2>
    <div className="flex flex-wrap gap-1 items-center">
      <select className="field" value={focus} onChange={(e) => setFocus(+e.target.value)}>{classes.slice(0, N_CLASSES).map((c) => <option key={c.id} value={c.id}>{cname(lang, c)}</option>)}</select>
      <button className="btn" onClick={showMap}>{t("Petakan", "Map it")}</button>
      <button className="btn" disabled={busy} onClick={overTime}>{busy ? "…" : t("Semua tahun", "All years")}</button>
    </div>
    <p className="text-xs muted"><span style={{ color: "#2faa55" }}>■</span> {t("inti", "core")} <span style={{ color: "#DDCC77" }}>■</span> {t("tepi", "edge")} <span style={{ color: "#CC3311" }}>■</span> {t("patch < 5 ha", "patch < 5 ha")}</p>
    {series && <><Chart height={180} option={{ tooltip: { trigger: "axis" }, legend: { textStyle: { color: "#9db0c8" } }, grid: { left: 48, right: 44, top: 30, bottom: 22 },
      xAxis: { type: "category", data: series.map((s) => s.year) }, yAxis: [{ type: "value", name: "ha" }, { type: "value", name: "NP" }],
      series: [{ name: t("Luas", "Area"), type: "line", data: series.map((s) => +s.area.toFixed(1)) }, { name: t("Inti", "Core"), type: "line", data: series.map((s) => +s.core.toFixed(1)) }, { name: "NP", type: "bar", yAxisIndex: 1, data: series.map((s) => s.np), itemStyle: { opacity: 0.35 } }] }} />
      <table><thead><tr><th>{t("Tahun", "Year")}</th><th>ha</th><th>NP</th><th>{t("Inti ha", "Core ha")}</th><th>Meff</th></tr></thead><tbody>{series.map((s) => <tr key={s.year}><td>{s.year}</td><td>{fmt(s.area)}</td><td>{s.np}</td><td>{fmt(s.core)}</td><td>{fmt(s.meff, 1)}</td></tr>)}</tbody></table></>}
    <p className="muted text-xs">{t("Nilai bergantung pada resolusi 10 m, luas AOI, unit pemetaan, dan kesalahan klasifikasi; bandingkan hanya dengan pengaturan yang sama. Ini bukan penilaian kesesuaian habitat spesies.",
      "Values depend on the 10 m resolution, AOI extent, mapping unit and classification errors; compare only with identical settings. This is not a species habitat assessment.")}</p>
  </div>);
}
