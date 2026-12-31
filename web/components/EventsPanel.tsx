"use client";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { json } from "../lib/data";
import { toMerc } from "../lib/geo";
import type { ClassDef, Dataset } from "../lib/types";
import { fmt } from "./ChangePanel";
import { download } from "./ExportPanel";
import { cname, LangCtx, useT } from "./i18n";

export type ChangeEvent = {
  id: number; from_id: number; to_id: number; area_ha: number; last_before: number; first_after: number;
  interval_share: number; years_after: number; fit: number; confidence: number; bbox: [number, number, number, number];
};
type Feature = { type: "Feature"; properties: ChangeEvent; geometry: { type: string; coordinates: any } };
type Status = "confirmed" | "rejected" | "unsure";

export const outerRing = (g: Feature["geometry"]): [number, number][] =>
  g.type === "Polygon" ? g.coordinates[0] : [...g.coordinates].sort((a: any, b: any) => b[0].length - a[0].length)[0][0];

/** Crop of one year's image around the event, taken from the same layers as the map. */
function Chip({ ds, year, bbox, caption }: { ds: Dataset; year: number; bbox: ChangeEvent["bbox"]; caption: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let on = true;
    ds.load(year).then((l) => {
      const im = new Image();
      im.onload = () => {
        const cv = ref.current;
        if (!on || !cv) return;
        const [x0, y0] = toMerc(ds.grid.corners[0][0], ds.grid.corners[0][1]);
        const px = (lon: number, lat: number) => { const [x, y] = toMerc(lon, lat); return [(x - x0) / ds.grid.res, (y0 - y) / ds.grid.res]; };
        const [ax, ay] = px(bbox[0], bbox[3]), [bx, by] = px(bbox[2], bbox[1]);
        const side = Math.max(60, 1.8 * Math.max(bx - ax, by - ay));
        const sx = (ax + bx) / 2 - side / 2, sy = (ay + by) / 2 - side / 2;
        const g = cv.getContext("2d")!;
        g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
        g.drawImage(im, sx, sy, side, side, 0, 0, cv.width, cv.height);
        const k = cv.width / side;
        g.strokeStyle = "#ff3bd4"; g.lineWidth = 2;
        g.strokeRect((ax - sx) * k, (ay - sy) * k, (bx - ax) * k, (by - ay) * k);
      };
      im.src = l.rgbUrl;
    });
    return () => { on = false; };
  }, [ds, year, bbox]);
  return <figure style={{ margin: 0, flex: 1 }}><canvas ref={ref} width={180} height={180} style={{ width: "100%", borderRadius: 6, background: "#000" }} /><figcaption className="muted text-xs">{caption}</figcaption></figure>;
}

export default function EventsPanel({ ds, classes, onShow }:
  { ds: Dataset; classes: ClassDef[]; onShow: (ring: [number, number][], center: [number, number], e: ChangeEvent) => void }) {
  const t = useT(), lang = useContext(LangCtx);
  const [data, setData] = useState<{ features: Feature[]; method: any } | null | false>(null);
  const [from, setFrom] = useState(-1), [to, setTo] = useState(-1), [minHa, setMinHa] = useState(1), [minConf, setMinConf] = useState(0.6);
  const [sel, setSel] = useState<number | null>(null);
  const [status, setStatus] = useState<Record<number, Status>>({});
  const key = `terra-events-${ds.id}`;
  useEffect(() => {
    setData(null); setSel(null);
    if (ds.source !== "precomputed") return setData(false);
    let on = true;
    json<any>(`/data/${ds.id}/events.json`).then((d) => on && setData(d)).catch(() => on && setData(false));
    try { setStatus(JSON.parse(localStorage.getItem(key) || "{}")); } catch { setStatus({}); }
    return () => { on = false; };
  }, [ds]);
  const list = useMemo(() => (data ? data.features.filter((f) => {
    const p = f.properties;
    return (from < 0 || p.from_id === from) && (to < 0 || p.to_id === to) && p.area_ha >= minHa && p.confidence >= minConf;
  }) : []), [data, from, to, minHa, minConf]);
  if (data === null) return <p>…</p>;
  if (!data) return <p className="muted">{t("Peristiwa perubahan butuh deret minimal 4 tahun, jadi hanya tersedia untuk lima studi kasus.", "Change events need a series of at least 4 years, so they exist only for the five case studies.")}</p>;

  const name = (i: number) => cname(lang, classes[i]);
  const pick = (f: Feature) => {
    const p = f.properties;
    setSel(p.id);
    onShow(outerRing(f.geometry), [(p.bbox[0] + p.bbox[2]) / 2, (p.bbox[1] + p.bbox[3]) / 2], p);
  };
  const mark = (id: number, s: Status) => {
    const next = { ...status, [id]: s };
    setStatus(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const cur = data.features.find((f) => f.properties.id === sel)?.properties;
  const scenes = (y: number) => ds.perYear.find((p) => p.year === y)?.scenes.map((s) => s.datetime.slice(0, 10)).sort() ?? [];
  const range = (y: number) => { const d = scenes(y); return d.length ? `${d[0]} – ${d[d.length - 1]}` : String(y); };
  const statusName: Record<Status, string> = { confirmed: t("terkonfirmasi", "confirmed"), rejected: t("ditolak", "rejected"), unsure: t("ragu", "unsure") };
  const options = <>{<option value={-1}>{t("semua", "any")}</option>}{classes.map((c) => <option key={c.id} value={c.id}>{name(c.id)}</option>)}</>;

  return (<div>
    <h2>{t("Peristiwa perubahan", "Change events")} {data.method.years[0]}–{data.method.years.at(-1)}</h2>
    <p className="muted text-xs">{t(`Satu peralihan menetap dari deret tahunan (min. ${data.method.min_years_each_side} tahun tiap sisi, kecocokan ≥${data.method.min_fit}, keyakinan ≥${data.method.confidence_threshold}, luas ≥${data.method.min_area_ha} ha). Semua masih KANDIDAT: akurasinya belum diuji.`,
      `One persistent step in the yearly series (min ${data.method.min_years_each_side} years each side, fit ≥${data.method.min_fit}, confidence ≥${data.method.confidence_threshold}, area ≥${data.method.min_area_ha} ha). All are CANDIDATES: their accuracy has not been assessed.`)}</p>
    <div className="flex flex-wrap gap-2 text-xs">
      <label>{t("Dari", "From")} <select className="field" value={from} onChange={(e) => setFrom(+e.target.value)}>{options}</select></label>
      <label>{t("Ke", "To")} <select className="field" value={to} onChange={(e) => setTo(+e.target.value)}>{options}</select></label>
      <label>{t("Luas min", "Min area")} <select className="field" value={minHa} onChange={(e) => setMinHa(+e.target.value)}>{[0.5, 1, 2, 5, 10].map((v) => <option key={v} value={v}>{v} ha</option>)}</select></label>
      <label>{t("Keyakinan min", "Min confidence")} <select className="field" value={minConf} onChange={(e) => setMinConf(+e.target.value)}>{[0.6, 0.7, 0.8, 0.9].map((v) => <option key={v}>{v}</option>)}</select></label>
    </div>
    <p><b>{list.length}</b> {t("peristiwa", "events")} · <b>{fmt(list.reduce((s, f) => s + f.properties.area_ha, 0), 1)} ha</b></p>
    <button className="btn" disabled={!list.length} onClick={() => download(`events_${ds.id}.geojson`, JSON.stringify({ type: "FeatureCollection", method: data.method,
      features: list.map((f) => ({ ...f, properties: { ...f.properties, review: status[f.properties.id] ?? "not reviewed" } })) }))}>{t("Ekspor GeoJSON", "Export GeoJSON")}</button>

    {cur && <div className="my-2 p-2 border rounded" style={{ borderColor: "var(--line)" }}>
      <b>#{cur.id} {name(cur.from_id)} → {name(cur.to_id)}</b>
      <div className="flex gap-2 my-1">
        <Chip ds={ds} year={cur.last_before} bbox={cur.bbox} caption={`${t("sebelum", "before")} ${cur.last_before}`} />
        <Chip ds={ds} year={cur.first_after} bbox={cur.bbox} caption={`${t("sesudah", "after")} ${cur.first_after}`} />
      </div>
      <p className="text-xs">{t(
        `Antara komposit ${cur.last_before} dan ${cur.first_after}, terdeteksi kandidat peralihan ${name(cur.from_id)} → ${name(cur.to_id)} seluas ${fmt(cur.area_ha, 2)} ha. Kelas baru bertahan pada ${cur.years_after} tahun observasi. Penyebabnya tidak diketahui dari data ini.`,
        `Between the ${cur.last_before} and ${cur.first_after} composites, a candidate ${name(cur.from_id)} → ${name(cur.to_id)} transition of ${fmt(cur.area_ha, 2)} ha was detected. The new class persists over ${cur.years_after} observation years. The cause cannot be determined from these data.`)}</p>
      <table><tbody>
        <tr><td>{t("Pusat", "Centre")}</td><td>{((cur.bbox[1] + cur.bbox[3]) / 2).toFixed(5)}, {((cur.bbox[0] + cur.bbox[2]) / 2).toFixed(5)}</td></tr>
        <tr><td>{t("Keyakinan model", "Model confidence")}</td><td>{fmt(cur.confidence, 2)}</td></tr>
        <tr><td>{t("Kecocokan deret", "Series fit")}</td><td>{fmt(cur.fit, 2)}</td></tr>
        <tr><td>{t("Piksel dengan interval sama", "Pixels sharing the interval")}</td><td>{fmt(100 * cur.interval_share)}%</td></tr>
        <tr><td>{t("Citra sebelum", "Scenes before")}</td><td>{range(cur.last_before)}</td></tr>
        <tr><td>{t("Citra sesudah", "Scenes after")}</td><td>{range(cur.first_after)}</td></tr>
        <tr><td>{t("Tinjauan Anda", "Your review")}</td><td>{status[cur.id] ? statusName[status[cur.id]] : t("belum diverifikasi", "not verified")}</td></tr>
      </tbody></table>
      <div className="flex gap-1 mt-1">{(Object.keys(statusName) as Status[]).map((s) => <button key={s} className={`btn ${status[cur.id] === s ? "on" : ""}`} onClick={() => mark(cur.id, s)}>{statusName[s]}</button>)}</div>
    </div>}

    <table><thead><tr><th>#</th><th>{t("Peralihan", "Transition")}</th><th>ha</th><th>{t("Interval", "Interval")}</th></tr></thead>
      <tbody>{list.slice(0, 100).map((f) => { const p = f.properties; return <tr key={p.id} onClick={() => pick(f)} style={{ cursor: "pointer", background: sel === p.id ? "var(--line)" : undefined }}>
        <td><button className="underline" onClick={() => pick(f)}>{p.id}</button></td><td style={{ textAlign: "left" }}>{name(p.from_id)} → {name(p.to_id)}{status[p.id] ? ` (${statusName[status[p.id]]})` : ""}</td><td>{fmt(p.area_ha, 1)}</td><td>{p.last_before}–{p.first_after}</td></tr>; })}</tbody></table>
    {list.length > 100 && <p className="muted text-xs">{t("Menampilkan 100 terbesar.", "Showing the 100 largest.")}</p>}
  </div>);
}
