"use client";
import { useEffect, useState } from "react";
import { json } from "../lib/data";
import type { Dataset } from "../lib/types";
import { fmt } from "./ChangePanel";
import { useT } from "./i18n";

export default function QualityPanel({ ds, year }: { ds: Dataset; year: number }) {
  const t = useT();
  const [q, setQ] = useState<any>(null), [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setQ(null); setOpen(null);
    if (ds.source !== "precomputed") return setQ(false);
    let on = true;
    json(`/data/${ds.id}/qc.json`).then((x) => on && setQ(x)).catch(() => on && setQ(false));
    return () => { on = false; };
  }, [ds]);
  if (q === null) return <p>…</p>;
  if (!q) return <p className="muted">{t("Laporan mutu rinci tersedia untuk lima studi kasus. Untuk AOI bebas, lihat fraksi jernih tiap citra di tab Peta.", "Detailed quality reports exist for the five case studies. For a free AOI see each scene's clear fraction in the Map tab.")}</p>;
  const y = q.years.find((v: any) => v.year === year);
  const v = (x: number | null, d = 1) => (x === null ? "–" : fmt(x, d));
  return (<div>
    <h2>{t("Mutu citra", "Scene quality")} {year}</h2>
    <p className="muted text-xs">{t(`Skor = 100 × jernih × kabut × radiometri × geometri × musim. Ini aturan heuristik untuk memeringkat citra satu musim, bukan ukuran akurasi. Citra yang tampak bagus belum tentu paling cocok untuk analisis. ${y?.scenes.length ?? 0} dari ${y?.candidates ?? 0} kandidat dipakai.`,
      `Score = 100 × clear × haze × radiometry × geometry × season. A heuristic to rank scenes of one season, not an accuracy measure. A good-looking image is not necessarily the most suitable. ${y?.scenes.length ?? 0} of ${y?.candidates ?? 0} candidates used.`)}</p>
    {y && <div style={{ overflowX: "auto" }}><table><thead><tr><th>{t("Tanggal", "Date")}</th><th>{t("Skor", "Score")}</th><th>{t("Jernih", "Clear")}%</th><th>{t("Kabut", "Haze")}</th><th>{t("Geser m", "Shift m")}</th></tr></thead>
      <tbody>{[...y.scenes].sort((a: any, b: any) => b.score - a.score).map((s: any, i: number) => (<FragmentRow key={s.id} s={s} best={i === 0} open={open === s.id} toggle={() => setOpen(open === s.id ? null : s.id)} v={v} t={t} />))}</tbody></table></div>}
    <h2>{t("Konsistensi antar tahun", "Consistency between years")}</h2>
    <p className="muted text-xs">{t(`Rasio reflektansi komposit terhadap ${q.reference_year} pada ${fmt(q.pif_pixels)} piksel terbangun yang stabil, dan pergeseran geometrik. Rasio jauh dari 1 berarti sebagian perubahan spektral bisa berasal dari kondisi pengamatan.`,
      `Composite reflectance ratio to ${q.reference_year} over ${fmt(q.pif_pixels)} stable built-up pixels, and geometric shift. Ratios far from 1 mean part of a spectral change may come from observing conditions.`)}</p>
    <table><thead><tr><th>{t("Tahun", "Year")}</th><th>Red</th><th>NIR</th><th>SWIR1</th><th>{t("Geser m", "Shift m")}</th></tr></thead>
      <tbody>{q.years.map((r: any) => <tr key={r.year}><td>{r.year}</td>{["red", "nir", "swir16"].map((b) => <td key={b} style={{ color: Math.abs(r.pif_ratio_to_ref[b] - 1) > 0.1 ? "var(--gold)" : undefined }}>{fmt(r.pif_ratio_to_ref[b], 2)}</td>)}<td>{fmt(r.shift_to_ref_m, 1)}</td></tr>)}</tbody></table>
    <p className="muted text-xs">{t("Tidak dinilai: striping, BRDF/sudut pandang, efek adjacency.", "Not assessed: striping, BRDF / view angle, adjacency effect.")}</p>
  </div>);
}

function FragmentRow({ s, best, open, toggle, v, t }: any) {
  return (<>
    <tr><td><button className="underline" onClick={toggle} aria-expanded={open}>{s.datetime.slice(0, 10)}</button>{best ? " ★" : ""}</td><td>{fmt(s.score)}</td><td>{fmt(s.clear_pct)}</td><td>{v(s.haze_excess, 3)}</td><td>{v(s.shift_m)}</td></tr>
    {open && <tr><td colSpan={5} style={{ textAlign: "left" }} className="text-xs">
      {s.id}<br />{t("Awan", "Cloud")} {s.cloud_pct}% · cirrus {s.cirrus_pct}% · {t("bayangan", "shadow")} {s.shadow_pct}% · {t("kosong", "no data")} {s.nodata_pct}% · {t("jenuh", "saturated")} {s.saturated_pct}% · {t("salju", "snow")} {s.snow_pct}%<br />
      {t("Rasio kecerahan", "Brightness ratio")} {v(s.brightness_ratio, 2)} · {t("elevasi matahari", "sun elevation")} {v(s.sun_elevation)}° · {t("selisih dari tengah musim", "offset from mid-season")} {s.season_offset_days} {t("hari", "days")}<br />
      {t("Faktor", "Factors")}: {Object.entries(s.factors).map(([k, x]) => `${k} ${x}`).join(" · ")}
    </td></tr>}
  </>);
}
