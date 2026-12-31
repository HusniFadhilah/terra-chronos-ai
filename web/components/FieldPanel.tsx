"use client";
import { useContext, useEffect, useState } from "react";
import { N_CLASSES } from "../lib/analysis";
import { allRecords, deleteRecord, fromGeoJSON, putRecord, shrink, toGeoJSON, type FieldRecord } from "../lib/field";
import { pixelAt } from "../lib/geo";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import { fmt } from "./ChangePanel";
import { download } from "./ExportPanel";
import { cname, LangCtx, useT } from "./i18n";

export default function FieldPanel({ ds, classes, layer, point, onGoto }:
  { ds: Dataset; classes: ClassDef[]; layer: YearLayer | null; point: [number, number] | null; onGoto: (p: [number, number]) => void }) {
  const t = useT(), lang = useContext(LangCtx);
  const [rows, setRows] = useState<FieldRecord[]>([]);
  const [pos, setPos] = useState<{ lon: number; lat: number; accuracyM: number | null; source: "gps" | "map" } | null>(null);
  const [label, setLabel] = useState(4), [conf, setConf] = useState<FieldRecord["confidence"]>("medium");
  const [notes, setNotes] = useState(""), [photo, setPhoto] = useState<string | undefined>(), [msg, setMsg] = useState("");
  const refresh = () => allRecords().then((r) => setRows(r.filter((x) => x.dataset === ds.id).sort((a, b) => b.observedAt.localeCompare(a.observedAt))))
    .catch(() => setMsg(t("Penyimpanan lokal tidak tersedia di browser ini.", "Local storage is not available in this browser.")));
  useEffect(() => { refresh(); setPos(null); }, [ds]);

  const gps = () => {
    setMsg(t("Meminta lokasi…", "Requesting location…"));
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lon: p.coords.longitude, lat: p.coords.latitude, accuracyM: p.coords.accuracy, source: "gps" }); setMsg(""); },
      (e) => setMsg(`${t("Lokasi tidak didapat", "Location unavailable")}: ${e.message}`), { enableHighAccuracy: true, timeout: 20000 });
  };
  const save = async () => {
    if (!pos) return;
    try {
      await putRecord({ id: crypto.randomUUID(), dataset: ds.id, ...pos, label, confidence: conf, notes, photo, observedAt: new Date().toISOString() });
      setNotes(""); setPhoto(undefined); setPos(null); setMsg(t("Tersimpan di perangkat ini.", "Saved on this device.")); refresh();
    } catch (e) { setMsg(String(e)); }
  };
  const mapClass = (r: FieldRecord) => {
    if (!layer) return null;
    const i = pixelAt(ds.grid, r.lon, r.lat);
    return i < 0 || layer.cls[i] >= N_CLASSES ? null : layer.cls[i];
  };
  const compared = rows.map((r) => ({ r, m: mapClass(r) })).filter((x) => x.m !== null);

  return (<div>
    <h2>{t("Observasi lapangan", "Field observations")}</h2>
    <p className="muted text-xs">{t("Data hanya disimpan di perangkat ini. Lokasi dibaca hanya saat Anda menekan tombol. Belum ada sinkronisasi ke server; ekspor untuk memindahkan.", "Data stay on this device. Location is read only when you press the button. There is no server sync yet; export to move data.")}</p>
    <div className="flex flex-wrap gap-1">
      <button className="btn" onClick={gps}>{t("Pakai lokasi GPS", "Use GPS location")}</button>
      <button className="btn" disabled={!point} onClick={() => point && setPos({ lon: point[0], lat: point[1], accuracyM: null, source: "map" })}>{t("Pakai titik yang diklik", "Use clicked point")}</button>
    </div>
    {pos && <p className="text-xs">{pos.lat.toFixed(6)}, {pos.lon.toFixed(6)} ({pos.source}{pos.accuracyM !== null ? `, ±${fmt(pos.accuracyM)} m` : ""}){pixelAt(ds.grid, pos.lon, pos.lat) < 0 ? ` · ${t("di luar wilayah studi ini", "outside this study area")}` : ""}</p>}
    <div className="flex flex-wrap gap-2 my-1">
      <label>{t("Tutupan lahan", "Land cover")} <select className="field" value={label} onChange={(e) => setLabel(+e.target.value)}>{classes.map((c) => <option key={c.id} value={c.id}>{cname(lang, c)}</option>)}</select></label>
      <label>{t("Keyakinan", "Confidence")} <select className="field" value={conf} onChange={(e) => setConf(e.target.value as FieldRecord["confidence"])}><option value="high">{t("tinggi", "high")}</option><option value="medium">{t("sedang", "medium")}</option><option value="low">{t("rendah", "low")}</option></select></label>
    </div>
    <textarea className="field w-full" rows={2} placeholder={t("Catatan", "Notes")} value={notes} onChange={(e) => setNotes(e.target.value)} />
    <label className="block text-xs">{t("Foto", "Photo")} <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) shrink(f).then(setPhoto).catch(() => setMsg(t("Foto tidak bisa dibaca.", "Cannot read the photo."))); }} /></label>
    {photo && <img src={photo} alt="" style={{ maxHeight: 120, borderRadius: 6 }} />}
    <div><button className="btn" disabled={!pos} onClick={save}>{t("Simpan observasi", "Save observation")}</button></div>
    {msg && <p role="status" className="text-xs">{msg}</p>}
    <h2>{rows.length} {t("observasi", "observations")}</h2>
    {compared.length > 0 && <p className="text-xs">{t("Sama dengan peta", "Matching the map")} {layer!.year}: {compared.filter((x) => x.m === x.r.label).length}/{compared.length}. <span className="muted">{t("Titik lapangan yang dipilih sendiri bukan sampel acak, jadi ini bukan angka akurasi.", "Self-chosen field points are not a random sample, so this is not an accuracy figure.")}</span></p>}
    <table><tbody>{rows.map((r) => { const m = mapClass(r); return <tr key={r.id}><td>{r.observedAt.slice(0, 10) || "–"}<br /><button className="underline text-xs" onClick={() => onGoto([r.lon, r.lat])}>{r.lat.toFixed(4)}, {r.lon.toFixed(4)}</button></td>
      <td style={{ textAlign: "left" }}>{cname(lang, classes[r.label])}<br /><span className="muted">{t("peta", "map")}: {m === null ? "–" : cname(lang, classes[m])}</span></td>
      <td>{r.photo && <img src={r.photo} alt="" style={{ height: 36, display: "inline" }} />} <button className="btn" aria-label={t("Hapus", "Delete")} onClick={() => { if (confirm(t("Hapus observasi ini?", "Delete this observation?"))) deleteRecord(r.id).then(refresh); }}>×</button></td></tr>; })}</tbody></table>
    <div className="flex flex-wrap gap-2 mt-1">
      <button className="btn" disabled={!rows.length} onClick={() => download(`field_${ds.id}.geojson`, JSON.stringify(toGeoJSON(rows, classes.map((c) => c.en))))}>{t("Ekspor GeoJSON", "Export GeoJSON")}</button>
      <label className="btn cursor-pointer">{t("Impor survei", "Import survey")}<input type="file" accept=".geojson,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          if (f.size > 20e6) throw new Error(">20 MB");
          const add = fromGeoJSON(await f.text(), ds.id);
          for (const r of add) await putRecord(r);
          setMsg(`${add.length} ${t("titik diimpor", "points imported")}`); refresh();
        } catch (x) { setMsg(`${t("Impor gagal", "Import failed")}: ${x}`); }
        e.target.value = "";
      }} /></label>
    </div>
  </div>);
}
