"use client";
import { useContext } from "react";
import { areas } from "../lib/analysis";
import { json } from "../lib/data";
import type { ClassDef, Dataset } from "../lib/types";
import { cname, LangCtx, useT } from "./i18n";

export function download(name: string, content: string | Blob, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const tbl = (head: string[], rows: unknown[][]) => `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;

export default function ExportPanel({ ds, classes, mapPng }: { ds: Dataset; classes: ClassDef[]; mapPng: () => void }) {
  const t = useT(), lang = useContext(LangCtx);
  const csv = () => download(`areas_${ds.id}.csv`, [["year", "class_id", "class", "area_ha"].join(","),
    ...ds.perYear.flatMap((p) => classes.map((c) => [p.year, c.id, `"${c.en}"`, p.areas_ha[c.id].toFixed(2)].join(",")))].join("\n"), "text/csv");

  async function report() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write("<p>…</p>");
    const pre = ds.source === "precomputed";
    const [meta, prov, val, thermal, events, coast, water] = await Promise.all([pre ? json<any>(`/data/${ds.id}/meta.json`) : null,
      pre ? json<any>(`/downloads/${ds.id}/provenance.json`) : null, json<any>("/data/validation.json").catch(() => null),
      pre ? json<any>(`/data/${ds.id}/thermal.json`).catch(() => null) : null, pre ? json<any>(`/data/${ds.id}/events.json`).catch(() => null) : null,
      pre ? json<any>(`/data/${ds.id}/coast.json`).catch(() => null) : null, pre ? json<any>(`/data/${ds.id}/water.json`).catch(() => null) : null]);
    const n2 = (x: number | null) => (x === null ? "-" : x.toFixed(2));
    const first = ds.perYear[0], last = ds.perYear[ds.perYear.length - 1];
    const [a, b] = await Promise.all([ds.load(first.year), ds.load(last.year)]);
    const rgb = (u: string) => `<figure><img src="${u.startsWith("data:") || u.startsWith("blob:") ? u : location.origin + u}" width="340"></figure>`;
    const main = val?.spatial_holdout_2021?.unet_ensemble;
    const sec = (n: number, title: string, body: string) => `<h2>${n}. ${title}</h2>${body}`;
    const html = [
      `<h1>TERRA CHRONOS AI: ${esc(ds.name)}</h1><p>${new Date().toISOString()}</p>`,
      sec(1, "Study area", `<p>Centre ${ds.center[1].toFixed(4)}, ${ds.center[0].toFixed(4)}; corners ${esc(JSON.stringify(ds.grid.corners))}</p>`),
      sec(2, "Research objective", `<p>Map land cover and candidate land cover change, ${first.year}–${last.year}.</p>`),
      sec(3, "Satellite data sources", "<p>Copernicus Sentinel-2 Level-2A surface reflectance, via Element 84 Earth Search (AWS Open Data).</p>"),
      sec(4, "Acquisition dates", tbl(["Year", "Scenes (date, AOI clear fraction)"], ds.perYear.map((p) => [p.year, p.scenes.map((s) => `${s.datetime.slice(0, 10)} (${s.clear})`).join(", ")]))),
      sec(5, "Native spatial resolution", "<p>10 m: B02, B03, B04, B08. 20 m (resampled to the 10 m grid): B05, B8A, B11, B12.</p>"),
      sec(6, "Preprocessing", "<p>SCL cloud, shadow, cirrus and snow masking; processing-baseline offset harmonisation; per-pixel median composite; UTM grid. No additional co-registration or topographic correction.</p>"),
      sec(7, "Segmentation model", "<p>Compact U-Net, 3-member deep ensemble, temperature scaling; trained on ESA WorldCover 2021 weak labels in areas outside the case studies.</p>"),
      sec(8, "Change detection", "<p>Post-classification comparison with a confidence threshold; persistence filter (two consecutive years at both ends) for exported change.</p>"),
      sec(9, "Validation design", `<p>${esc(val?.note ?? "Not available")} Reference: ${esc(val?.reference ?? "-")}</p>`),
      sec(10, "Accuracy assessment", main ? tbl(["Metric", "Value"], [["Overall agreement", main.overall_accuracy.toFixed(3)], ["Balanced", main.balanced_accuracy.toFixed(3)], ["Mean IoU", main.mean_iou.toFixed(3)], ["ECE", main.ece.toFixed(3)], ["Brier", main.brier.toFixed(3)]]) + "<p>Change accuracy: NOT assessed (no independent change reference).</p>" : "<p>Not available.</p>"),
      sec(11, "Land cover statistics (ha)", tbl(["Class", ...ds.perYear.map((p) => String(p.year))], classes.map((c) => [cname(lang, c), ...ds.perYear.map((p) => p.areas_ha[c.id].toFixed(0))]))),
      sec(12, "Transition matrix (ha, persistent change)", meta ? tbl([`${meta.change.from_year} \\ ${meta.change.to_year}`, ...classes.map((c) => c.en)], meta.change.matrix_persistent.map((r: number[], i: number) => [classes[i].en, ...r.map((x) => x.toFixed(0))])) : "<p>See the Change tab for on-demand analyses.</p>"),
      sec(13, "Uncertainty", tbl(["Year", "Mean confidence", "% below 0.6", "Mean clear observations"], ds.perYear.map((p) => [p.year, p.mean_confidence.toFixed(3), p.low_confidence_pct.toFixed(1), p.mean_clear_obs.toFixed(1)]))),
      sec(14, "Maps and legends", `${rgb(a.rgbUrl)}${rgb(b.rgbUrl)}<p>${classes.map((c) => `<span style="background:${c.color};padding:0 8px">&nbsp;</span> ${esc(cname(lang, c))}`).join(" &nbsp; ")}</p>`),
      sec(15, "Limitations", "<ul><li>Labels are weak (WorldCover), so scores are not field accuracy.</li><li>10–20 m data cannot resolve individual buildings or narrow roads.</li><li>Seasonal, tidal and haze effects can appear as change.</li><li>Detected transitions are candidates and do not establish cause or legality.</li></ul>"),
      sec(16, "Data licensing", "<p>Sentinel-2: Copernicus free and open data (contains modified Copernicus Sentinel data). ESA WorldCover © ESA, CC BY 4.0. Esri imagery: display only, not used for analysis.</p>"),
      sec(17, "Reproducibility", `<pre>${esc(JSON.stringify(prov ? { software: prov.software, model: prov.model, grid: prov.grid, analysis_time: prov.analysis_time } : { mode: "in-browser inference", scenes: ds.perYear.map((p) => p.scenes.map((s) => s.id)) }, null, 1))}</pre>`),
      sec(18, "Environmental indicator: surface urban heat island", thermal ? `<p>${esc(thermal.source)}. ${esc(thermal.definition)}. Surface temperature, not air temperature.</p>` +
        tbl(["Year", "SUHI °C (median)", "IQR", "Images", "Per-pixel uncertainty K"], thermal.years.map((y: any) => [y.year, n2(y.suhi_median), `${n2(y.suhi_q25)} - ${n2(y.suhi_q75)}`, y.suhi_scenes, n2(y.sigma_k)])) : "<p>Not computed for this area.</p>"),
      sec(19, "Change events (candidates, not verified)", events ? `<p>${events.method.total_events} events, ${events.method.total_area_ha} ha. Ten largest:</p>` +
        tbl(["#", "Transition", "ha", "Interval", "Confidence"], events.features.slice(0, 10).map((f: any) => [f.properties.id, `${classes[f.properties.from_id].en} to ${classes[f.properties.to_id].en}`, f.properties.area_ha, `${f.properties.last_before}-${f.properties.first_after}`, f.properties.confidence])) : "<p>Not computed for this area.</p>"),
      sec(20, "Shoreline change (optical composites, tide not corrected)", coast ? `<p>${esc(coast.method)}. Lost to sea ${coast.summary.lost_ha} ha, new land ${coast.summary.gained_ha} ha, water cut off from the sea ${coast.summary.enclosed_ha} ha, ponds opened to the sea ${coast.summary.opened_ha} ha. Transects: ${coast.summary.retreat} retreating, ${coast.summary.advance} advancing (${coast.summary.advance_engineered} onto embankment or fill), ${coast.summary.stable} stable.</p>` + (coast.note ? `<p>${esc(coast.note.en)}</p>` : "") : "<p>Not computed for this area.</p>"),
      sec(21, "Water-like surface from Sentinel-1 (not a verified flood map)", water ? `<p>${esc(water.source)}. ${esc(water.method)}. Smooth surfaces can look like water and floods between buildings are often missed.</p>` +
        tbl(["Year", "Permanent ha", "Sometimes ha", "Wet season ha", "New since first year ha", "Images wet/dry"], water.years.map((y: any) => [y.year, y.area_ha.permanent, y.area_ha.sometimes, y.area_ha.wet_season, y.new_since_first_ha, `${y.wet.scenes.length}/${y.dry.scenes.length}`])) : "<p>Not computed for this area.</p>"),
    ].join("");
    w.document.open();
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Report ${esc(ds.name)}</title><style>body{font:13px system-ui;max-width:900px;margin:24px auto;color:#111}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:2px 6px}pre{white-space:pre-wrap;font-size:11px}figure{display:inline-block;margin:4px}</style><button onclick="print()">Print / Save as PDF</button>${html}`);
    w.document.close();
  }

  const lowland = ["semarang", "demak", "jakarta"].includes(ds.id);   // cases with coast and radar products
  const files = [...(lowland ? ["shorelines.geojson", ...ds.years.map((y) => `radar_water_${y}.tif`)] : []), "change_events.geojson", "change_events.gpkg", ...ds.years.map((y) => `lst_celsius_${y}.tif`), "provenance.json", "stac_item.json", "statistics.xlsx", "change_polygons.geojson", "change_polygons.gpkg", "change_polygons.parquet", "change_polygons_shp.zip", "change_persistent.tif", "change_vector_magnitude.tif",
    ...ds.years.flatMap((y) => [`landcover_${y}.tif`, `confidence_${y}.tif`])];
  return (<div>
    <h2>{t("Laporan ilmiah", "Scientific report")}</h2>
    <button className="btn" onClick={report}>{t("Buat laporan (cetak ke PDF)", "Generate report (print to PDF)")}</button>
    <h2>{t("Ekspor cepat", "Quick export")}</h2>
    <div className="flex gap-1"><button className="btn" onClick={csv}>CSV</button><button className="btn" onClick={mapPng}>{t("Peta publikasi (PNG)", "Publication map (PNG)")}</button></div>
    {ds.source === "precomputed" ? <><h2>GeoTIFF (COG), GeoPackage, Shapefile, GeoParquet, STAC</h2>
      <ul>{files.map((f) => <li key={f}><a href={`/downloads/${ds.id}/${f}`} download>{f}</a></li>)}</ul></>
      : <p className="muted">{t("Analisis di browser mengekspor CSV, PNG, dan laporan. GeoTIFF/GeoPackage: jalankan pipeline Python atau API.", "In-browser runs export CSV, PNG and the report. For GeoTIFF/GeoPackage use the Python pipeline or API.")}</p>}
  </div>);
}
