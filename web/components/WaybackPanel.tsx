"use client";
import { useEffect, useState } from "react";
import { acquisition, localChanges, releases, type Release } from "../lib/wayback";
import { useT } from "./i18n";

export default function WaybackPanel({ point, active, onPick, onCompare }:
  { point: [number, number]; active: Release | null; onPick: (r: Release | null) => void; onCompare: (a: Release, b: Release) => void }) {
  const t = useT();
  const [all, setAll] = useState<Release[]>([]);
  const [local, setLocal] = useState<Release[] | null>(null);
  const [info, setInfo] = useState<any>(null);
  const [status, setStatus] = useState("");
  const [a, setA] = useState<number>(0), [b, setB] = useState<number>(0);
  useEffect(() => { releases().then(setAll).catch(() => setStatus(t("Arsip Wayback tidak dapat dimuat.", "Could not load the Wayback archive."))); }, []);
  async function find() {
    setStatus("…");
    try {
      const l = await localChanges(all, point[0], point[1], 16, (n) => setStatus(`${n}…`));
      setLocal(l); setA(l[l.length - 1]?.num ?? 0); setB(l[0]?.num ?? 0); setStatus("");
    } catch { setStatus(t("Gagal memeriksa perubahan lokal.", "Could not check local changes.")); }
  }
  useEffect(() => { setInfo(null); if (active) acquisition(active, point[0], point[1], 16).then(setInfo).catch(() => setInfo(null)); }, [active?.num, point[0], point[1]]);
  const list = local ?? all;
  const get = (n: number) => list.find((r) => r.num === n);
  return (<div>
    <h2>Esri World Imagery Wayback</h2>
    <p className="muted">{t("Hanya untuk interpretasi visual; tidak dipakai melatih atau menghitung. Tanggal rilis ≠ tanggal akuisisi.", "Visual interpretation only; never used for training or measurement. Release date ≠ acquisition date.")}</p>
    <button className="btn" disabled={!all.length} onClick={find}>{t("Cari rilis yang berubah di pusat peta/titik", "Find releases that changed here")}</button> {status}
    {local && <p>{local.length} {t("rilis dengan citra berbeda", "releases with different imagery")}</p>}
    {active && <div className="my-2"><b>{t("Rilis", "Release")} {active.date}</b><br />{info ? <>{t("Akuisisi", "Acquired")}: <b>{info.date}</b><br />{t("Penyedia", "Provider")}: {info.provider}<br />{t("Resolusi asli", "Native resolution")}: {info.resolution ?? "?"} m · {t("akurasi posisi", "positional accuracy")} {info.accuracy ?? "?"} m</> : t("metadata dimuat / tidak tersedia", "metadata loading / unavailable")}
      <br /><button className="btn" onClick={() => onPick(null)}>{t("Kembali ke basemap terkini", "Back to current basemap")}</button></div>}
    {local && local.length > 1 && <div className="flex gap-1 flex-wrap my-2">
      {[[a, setA], [b, setB]].map(([v, set]: any, i) => <select key={i} className="field" value={v} onChange={(e) => set(+e.target.value)}>{local.map((r) => <option key={r.num} value={r.num}>{r.date}</option>)}</select>)}
      <button className="btn" onClick={() => get(a) && get(b) && onCompare(get(a)!, get(b)!)}>{t("Bandingkan (swipe)", "Compare (swipe)")}</button></div>}
    <ul style={{ maxHeight: 260, overflow: "auto" }}>{list.map((r) => <li key={r.num}><button className={`btn ${active?.num === r.num ? "on" : ""}`} onClick={() => onPick(r)}>{r.date}</button></li>)}</ul>
  </div>);
}
