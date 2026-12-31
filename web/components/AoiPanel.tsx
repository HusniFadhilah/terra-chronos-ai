"use client";
import { useState } from "react";
import { analyseAoi, insideRings, MAX_KM, parseRings } from "../lib/live";
import type { Dataset } from "../lib/types";
import { useT } from "./i18n";

export type Box = [number, number, number, number];
export default function AoiPanel({ box, setBox, drawing, startDraw, goTo, onResult }:
  { box: Box | null; setBox: (b: Box | null) => void; drawing: boolean; startDraw: () => void; goTo: (p: [number, number]) => void; onResult: (d: Dataset) => void }) {
  const t = useT();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any[]>([]);
  const [km, setKm] = useState(4);
  const [y1, setY1] = useState(2019), [y2, setY2] = useState(2026);
  const [from, setFrom] = useState("06-01"), [to, setTo] = useState("10-31");
  const [n, setN] = useState(5);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [rings, setRings] = useState<[number, number][][] | null>(null);
  const years = Array.from({ length: 2026 - 2017 + 1 }, (_, i) => 2017 + i);

  const around = (lon: number, lat: number, side = km) => {
    const d = side / 2 / 111.32, dx = d / Math.cos((lat * Math.PI) / 180);
    setRings(null); setBox([lon - dx, lat - d, lon + dx, lat + d]); goTo([lon, lat]);
  };
  const resize = (side: number) => {
    setKm(side);
    if (box && !rings) around((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, side);
  };
  async function search(e: React.FormEvent) {
    e.preventDefault();
    const m = q.match(/^\s*(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)\s*$/);
    if (m) return around(Number(m[3]), Number(m[1]));
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=&q=${encodeURIComponent(q)}`);
      setHits(await r.json());
    } catch { setLog([t("Pencarian alamat gagal.", "Address search failed.")]); }
  }
  async function upload(f?: File) {
    if (!f) return;
    try {
      const r = parseRings(f.name, await f.text());
      if (!r.length) throw new Error("no polygon");
      const xs = r.flat().map((p) => p[0]), ys = r.flat().map((p) => p[1]);
      const b: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      setRings(r); setBox(b); goTo([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    } catch { setLog([t("Berkas tidak berisi poligon GeoJSON/KML yang valid.", "No valid GeoJSON/KML polygon in the file.")]); }
  }
  async function run() {
    setBusy(true); setLog([]);
    const add = (s: string) => setLog((l) => [...l.slice(-60), s]);
    try {
      const ys = y1 === y2 ? [y1] : [Math.min(y1, y2), Math.max(y1, y2)];
      onResult(await analyseAoi(box!, ys, [from, to], n, add, rings ? insideRings(rings) : undefined));
      add(t("Selesai. Lihat tab Peta dan Perubahan.", "Done. See the Map and Change tabs."));
    } catch (e: any) { add("⚠ " + (e?.message ?? e)); }
    setBusy(false);
  }
  return (<div>
    <h2>{t("Wilayah mana pun", "Any region")}</h2>
    <p className="muted">{t(`Citra diunduh dan model dijalankan di browser Anda (maks. ${MAX_KM}×${MAX_KM} km). Sekitar 30–150 MB data per tahun.`, `Imagery is fetched and the model runs in your browser (max ${MAX_KM}×${MAX_KM} km). About 30–150 MB per year.`)}</p>
    <form onSubmit={search} className="flex gap-1"><input className="field flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Alamat, kota, atau -6.98, 110.42", "Address, city, or -6.98, 110.42")} /><button className="btn">{t("Cari", "Search")}</button></form>
    <ul>{hits.map((h) => <li key={h.place_id}><button className="text-left underline" onClick={() => { around(Number(h.lon), Number(h.lat)); setHits([]); }}>{h.display_name}</button></li>)}</ul>
    <div className="flex flex-wrap gap-2 items-center my-2">
      <label>{t("Sisi", "Side")} <select className="field" value={km} onChange={(e) => resize(+e.target.value)}>{[2, 4, 6, 8].map((v) => <option key={v} value={v}>{v} km</option>)}</select></label>
      <button className={`btn ${drawing ? "on" : ""}`} onClick={() => { setRings(null); startDraw(); }}>{t("Gambar kotak (2 klik)", "Draw box (2 clicks)")}</button>
      <label className="btn">{t("Unggah GeoJSON/KML", "Upload GeoJSON/KML")}<input hidden type="file" accept=".geojson,.json,.kml" onChange={(e) => upload(e.target.files?.[0])} /></label>
    </div>
    <div className="flex flex-wrap gap-2 items-center">
      <label>{t("Dari", "From")} <select className="field" value={y1} onChange={(e) => setY1(+e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
      <label>{t("Ke", "To")} <select className="field" value={y2} onChange={(e) => setY2(+e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
      <label>{t("Musim", "Season")} <input className="field w-16" value={from} onChange={(e) => setFrom(e.target.value)} /> – <input className="field w-16" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label>{t("Maks. citra/tahun", "Max scenes/year")} <select className="field" value={n} onChange={(e) => setN(+e.target.value)}>{[3, 5, 8, 12].map((v) => <option key={v}>{v}</option>)}</select></label>
    </div>
    <p>{box ? `AOI: ${box.map((v) => v.toFixed(4)).join(", ")}` : t("Belum ada AOI.", "No AOI yet.")}</p>
    <button className="btn on" disabled={!box || busy} onClick={run}>{busy ? t("Menganalisis…", "Analysing…") : t("Jalankan analisis AI", "Run AI analysis")}</button>
    <pre className="text-xs whitespace-pre-wrap muted">{log.join("\n")}</pre>
  </div>);
}
