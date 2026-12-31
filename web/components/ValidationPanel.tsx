"use client";
import { useContext, useEffect, useMemo, useState } from "react";
import { N_CLASSES, stratifiedEstimate } from "../lib/analysis";
import { json } from "../lib/data";
import { fromMerc, toMerc } from "../lib/geo";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import { cname, LangCtx, useT } from "./i18n";
import { fmt } from "./ChangePanel";
import { download } from "./ExportPanel";

export type Sample = { lon: number; lat: number; map: number; ref: number | null; year: number };
const PER_CLASS = 15;

function draw(ds: Dataset, l: YearLayer): Sample[] {
  const by: number[][] = Array.from({ length: N_CLASSES }, () => []);
  for (let i = 0; i < l.cls.length; i++) if (l.cls[i] < N_CLASSES) by[l.cls[i]].push(i);
  const [x0, y0] = toMerc(ds.grid.corners[0][0], ds.grid.corners[0][1]);
  const out: Sample[] = [];
  by.forEach((ix, c) => {
    if (ix.length < 50) return;
    for (let k = 0; k < PER_CLASS; k++) {
      const i = ix[Math.floor(Math.random() * ix.length)];
      const [lon, lat] = fromMerc(x0 + ((i % ds.grid.width) + 0.5) * ds.grid.res, y0 - (Math.floor(i / ds.grid.width) + 0.5) * ds.grid.res);
      out.push({ lon, lat, map: c, ref: null, year: l.year });
    }
  });
  return out.sort(() => Math.random() - 0.5);
}

export default function ValidationPanel({ ds, classes, layer, mapHa, onGoto }:
  { ds: Dataset; classes: ClassDef[]; layer: YearLayer | null; mapHa: number[]; onGoto: (p: [number, number]) => void }) {
  const t = useT(), lang = useContext(LangCtx);
  const [v, setV] = useState<any>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [k, setK] = useState(0);
  const key = `terra-samples-${ds.id}-${layer?.year}`;
  useEffect(() => { json("/data/validation.json").then(setV).catch(() => setV(false)); }, []);
  useEffect(() => { try { setSamples(JSON.parse(localStorage.getItem(key) || "[]")); } catch { setSamples([]); } setK(0); }, [key]);
  const save = (s: Sample[]) => { setSamples(s); try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* storage unavailable */ } };
  const done = samples.filter((s) => s.ref !== null) as (Sample & { ref: number })[];
  const est = useMemo(() => (done.length >= 10 ? stratifiedEstimate(done, mapHa) : null), [samples, mapHa]);
  const cur = samples[k];
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

  const table = (title: string, block: any) => block && (<>
    <h2>{title}</h2>
    <table><thead><tr><th>Model</th><th>OA</th><th>mIoU</th><th>F1</th><th>{t("Batas F1", "Boundary F1")}</th><th>ECE</th><th>Brier</th></tr></thead>
      <tbody>{Object.entries<any>(block).map(([n, m]) => <tr key={n}><td>{n}</td><td>{pct(m.overall_accuracy)}</td><td>{pct(m.mean_iou)}</td><td>{pct(m.macro_f1)}</td><td>{pct(m.boundary_f1)}</td><td>{m.ece.toFixed(3)}</td><td>{m.brier.toFixed(3)}</td></tr>)}</tbody></table>
  </>);
  const main = v?.spatial_holdout_2021?.unet_ensemble;
  return (<div>
    <p className="muted">{t("Angka model di bawah adalah KESESUAIAN dengan ESA WorldCover (label lemah, hasil model lain), bukan akurasi lapangan. Wilayah uji tidak pernah dipakai melatih.", "The model scores below are AGREEMENT with ESA WorldCover (weak labels from another model), not field accuracy. Test areas were never used for training.")}</p>
    {v === false && <p>{t("Laporan validasi belum tersedia.", "Validation report not available.")}</p>}
    {table(t("Uji spasial lintas wilayah (2021)", "Cross-region spatial holdout (2021)"), v?.spatial_holdout_2021)}
    {table(t("Uji temporal (2020, WorldCover v100)", "Temporal holdout (2020, WorldCover v100)"), v?.temporal_holdout_2020)}
    {main && <><h2>{t("Per kelas, ensemble 2021", "Per class, ensemble 2021")}</h2>
      <table><thead><tr><th>{t("Kelas", "Class")}</th><th>Precision</th><th>Recall</th><th>F1</th><th>IoU</th></tr></thead>
        <tbody>{main.per_class.filter((p: any) => p.support > 0).map((p: any) => <tr key={p.class_id}><td>{cname(lang, classes[p.class_id])}</td><td>{pct(p.precision ?? 0)}</td><td>{pct(p.recall ?? 0)}</td><td>{pct(p.f1 ?? 0)}</td><td>{pct(p.iou ?? 0)}</td></tr>)}</tbody></table>
      <h2>Confusion matrix ({t("baris = referensi, % baris", "rows = reference, row %")})</h2>
      <table><tbody>{main.confusion.map((r: number[], i: number) => { const s = r.reduce((a, b) => a + b, 0); return s ? <tr key={i}><td>{cname(lang, classes[i])}</td>{r.map((x, j) => <td key={j} title={cname(lang, classes[j])} style={{ background: `rgba(34,139,85,${x / s})` }}>{Math.round((100 * x) / s)}</td>)}</tr> : null; })}</tbody></table></>}
    <h2>{t("Validasi Anda sendiri (sampling acak berstrata)", "Your own validation (stratified random sample)")} {layer?.year}</h2>
    <p className="muted">{t("Interpretasi tiap titik pada citra resolusi tinggi (periksa tanggalnya di tab Wayback). Hasil: akurasi dan luas terkoreksi dengan selang kepercayaan 95%. Perubahan antar-tahun belum punya data referensi.", "Interpret each point on high-resolution imagery (check its date in the Wayback tab). Result: accuracy and adjusted area with 95% intervals. No reference data exists yet for the change maps.")}</p>
    <div className="flex flex-wrap gap-1">
      <button className="btn" disabled={!layer} onClick={() => { save(draw(ds, layer!)); setK(0); }}>{t("Buat sampel baru", "New sample")}</button>
      {samples.length > 0 && <button className="btn" onClick={() => download(`samples_${ds.id}_${layer?.year}.geojson`, JSON.stringify({ type: "FeatureCollection", features: samples.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { map_class: s.map, ref_class: s.ref, year: s.year } })) }))}>{t("Ekspor anotasi", "Export annotations")}</button>}
    </div>
    {cur && <div className="my-2">
      <p>{t("Titik", "Point")} {k + 1}/{samples.length} · {t("sudah dilabeli", "labelled")} {done.length}</p>
      <div className="flex gap-1 my-1"><button className="btn" onClick={() => onGoto([cur.lon, cur.lat])}>{t("Lihat di peta", "Show on map")}</button>
        <button className="btn" disabled={k === 0} onClick={() => setK(k - 1)}>←</button><button className="btn" disabled={k >= samples.length - 1} onClick={() => setK(k + 1)}>→</button></div>
      <div className="flex flex-wrap gap-1">{classes.map((c) => <button key={c.id} className={`btn ${cur.ref === c.id ? "on" : ""}`} onClick={() => { save(samples.map((s, j) => (j === k ? { ...s, ref: c.id } : s))); if (k < samples.length - 1) { setK(k + 1); onGoto([samples[k + 1].lon, samples[k + 1].lat]); } }}>{cname(lang, c)}</button>)}</div>
    </div>}
    {est && <>{classes.some((c) => mapHa[c.id] > 0 && done.filter((s) => s.map === c.id).length < 10) && <p role="alert" className="text-xs" style={{ color: "var(--gold)" }}>⚠ {t("Ada kelas peta dengan kurang dari 10 titik berlabel: angka dan selang di bawah belum bisa diandalkan (selang 0% bukan berarti pasti).", "Some map classes have fewer than 10 labelled points: figures and intervals below are not reliable yet (a 0% interval does not mean certainty).")}</p>}<p><b>{t("Akurasi keseluruhan", "Overall accuracy")}: {pct(est.oa)} ± {pct(est.oaCi95)}</b> <span className="muted">(n={done.length}, {t("strata tercakup", "strata covered")} {pct(est.coveredAreaFraction)})</span></p>
      <table><thead><tr><th>{t("Kelas", "Class")}</th><th>{t("Peta ha", "Mapped ha")}</th><th>{t("Terkoreksi ha", "Adjusted ha")}</th><th>±95%</th><th>UA</th><th>PA</th></tr></thead>
        <tbody>{classes.filter((c) => mapHa[c.id] > 0).map((c) => <tr key={c.id}><td>{cname(lang, c)}</td><td>{fmt(mapHa[c.id])}</td><td>{fmt(est.area[c.id].ha)}</td><td>{fmt(est.area[c.id].ci95)}</td><td>{est.users[c.id] === null ? "–" : pct(est.users[c.id]!)}</td><td>{est.producers[c.id] === null ? "–" : pct(est.producers[c.id]!)}</td></tr>)}</tbody></table></>}
    {done.some((s) => s.ref !== s.map) && <><h2>{t("Titik yang salah klasifikasi", "Misclassified samples")}</h2>
      <table><thead><tr><th>{t("Titik", "Point")}</th><th>{t("Peta", "Map")}</th><th>{t("Referensi", "Reference")}</th></tr></thead>
        <tbody>{samples.map((s, j) => s.ref !== null && s.ref !== s.map ? <tr key={j}><td><button className="underline" onClick={() => { setK(j); onGoto([s.lon, s.lat]); }}>#{j + 1}</button></td><td>{cname(lang, classes[s.map])}</td><td>{cname(lang, classes[s.ref])}</td></tr> : null)}</tbody></table></>}
  </div>);
}
