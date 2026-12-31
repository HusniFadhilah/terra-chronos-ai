"use client";
import { useContext, useMemo } from "react";
import { areas, changeMask, N_CLASSES, transitions } from "../lib/analysis";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import Chart from "./Chart";
import { cname, LangCtx, useT } from "./i18n";

export const fmt = (v: number, d = 0) => v.toLocaleString("id-ID", { maximumFractionDigits: d, minimumFractionDigits: d });

export default function ChangePanel({ ds, classes, a, b, mask, ha }:
  { ds: Dataset; classes: ClassDef[]; a: YearLayer; b: YearLayer; mask: Uint8Array; ha: number }) {
  const t = useT(), lang = useContext(LangCtx);
  const s = useMemo(() => {
    const A = areas(a.cls, ha), B = areas(b.cls, ha), M = transitions(a.cls, b.cls, ha, mask);
    const raw = changeMask({ a: a.cls, b: b.cls, confA: a.conf, confB: b.conf, threshold: 0 });
    let n = 0, r = 0;
    for (let i = 0; i < mask.length; i++) { n += mask[i]; r += raw[i]; }
    return { A, B, M, changed: n * ha, raw: r * ha, total: A.reduce((x, y) => x + y, 0) };
  }, [a, b, mask, ha]);

  const present = classes.filter((c) => s.A[c.id] + s.B[c.id] > 0.5);
  const sankey = useMemo(() => {
    const links = [];
    for (let i = 0; i < N_CLASSES; i++) for (let j = 0; j < N_CLASSES; j++)
      if (i !== j && s.M[i][j] >= 1) links.push({ source: `${cname(lang, classes[i])} ${a.year}`, target: `${cname(lang, classes[j])} ${b.year}`, value: +s.M[i][j].toFixed(1) });
    const names = [...new Set(links.flatMap((l) => [l.source, l.target]))];
    return { tooltip: {}, series: [{ type: "sankey" as const, left: 4, right: 110, nodeWidth: 10, label: { fontSize: 10 },
      lineStyle: { color: "gradient" as const, opacity: 0.5 },
      data: names.map((n) => ({ name: n, itemStyle: { color: classes.find((c) => n.startsWith(cname(lang, c)))?.color } })), links }] };
  }, [s, lang, a.year, b.year]);

  const trend = useMemo(() => ({
    tooltip: { trigger: "axis" as const }, grid: { left: 46, right: 8, top: 8, bottom: 22 },
    xAxis: { type: "category" as const, data: ds.perYear.map((p) => String(p.year)) },
    yAxis: { type: "value" as const, name: "ha" },
    series: present.map((c) => ({ name: cname(lang, c), type: "line" as const, color: c.color,
      data: ds.perYear.map((p) => Math.round(p.areas_ha[c.id])) })),
  }), [ds, lang, present.length]);

  const rows: [number, number, number][] = [];
  s.M.forEach((r, i) => r.forEach((v, j) => { if (i !== j && v >= 1) rows.push([i, j, v]); }));
  rows.sort((x, y) => y[2] - x[2]);

  return (<div>
    <h2>{t("Perubahan", "Change")} {a.year} → {b.year}</h2>
    <p>{t("Kandidat perubahan lolos filter", "Candidate change after filters")}: <b>{fmt(s.changed)} ha</b>{" "}
      <span className="muted">({t("tanpa filter", "unfiltered")}: {fmt(s.raw)} ha; AOI {fmt(s.total)} ha)</span></p>
    <table><thead><tr><th>{t("Kelas", "Class")}</th><th>{a.year} ha</th><th>{b.year} ha</th><th>{t("Selisih", "Net")}</th><th>%</th><th>ha/{t("th", "yr")}</th></tr></thead>
      <tbody>{present.map((c) => { const d = s.B[c.id] - s.A[c.id]; return (
        <tr key={c.id}><td><span style={{ background: c.color }} className="inline-block w-2.5 h-2.5 mr-1" />{cname(lang, c)}</td>
          <td>{fmt(s.A[c.id])}</td><td>{fmt(s.B[c.id])}</td><td>{d > 0 ? "+" : ""}{fmt(d)}</td>
          <td>{s.A[c.id] >= 1 ? fmt((100 * d) / s.A[c.id], 1) : "–"}</td><td>{b.year !== a.year ? fmt(d / (b.year - a.year), 1) : "–"}</td></tr>); })}</tbody></table>
    <p className="muted text-xs">{t("Luas per kelas mencakup seluruh piksel; transisi di bawah hanya yang lolos filter.", "Class areas use all pixels; transitions below only those passing the filters.")}</p>
    <h2>{t("Transisi terbesar (kandidat, perlu verifikasi)", "Largest transitions (candidates, need verification)")}</h2>
    <table><tbody>{rows.slice(0, 8).map(([i, j, v]) => (<tr key={`${i}-${j}`}><td>{cname(lang, classes[i])} → {cname(lang, classes[j])}</td><td>{fmt(v)} ha</td></tr>))}</tbody></table>
    {rows.length > 0 ? <><h2>Sankey</h2><Chart option={sankey} height={300} /></> : <p>{t("Tidak ada transisi ≥1 ha.", "No transition ≥1 ha.")}</p>}
    {ds.perYear.length > 1 && <><h2>{t("Tren luas tahunan", "Annual area trend")}</h2><Chart option={trend} /></>}
    <h2>{t("Matriks transisi (ha)", "Transition matrix (ha)")}</h2>
    <div style={{ overflowX: "auto" }}><table><thead><tr><th>{a.year}↓ {b.year}→</th>{present.map((c) => <th key={c.id} title={cname(lang, c)} style={{ color: c.color }}>{cname(lang, c).slice(0, 4)}</th>)}</tr></thead>
      <tbody>{present.map((r) => <tr key={r.id}><td>{cname(lang, r)}</td>{present.map((c) => <td key={c.id}>{fmt(s.M[r.id][c.id])}</td>)}</tr>)}</tbody></table></div>
  </div>);
}
