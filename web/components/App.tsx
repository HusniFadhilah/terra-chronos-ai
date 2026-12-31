"use client";
import CoastPanel from "./CoastPanel";
import WaterPanel from "./WaterPanel";
import type maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { areas, changeMask, INDICES, N_CLASSES, pixelHa } from "../lib/analysis";
import { json, loadClasses, loadDataset } from "../lib/data";
import { profile } from "../lib/elevation";
import { haversine, pixelAt, ringHa } from "../lib/geo";
import { changeMap, classMap, indexValue, scalarMap } from "../lib/render";
import type { ClassDef, Dataset, YearLayer } from "../lib/types";
import type { Release } from "../lib/wayback";
import AoiPanel, { type Box } from "./AoiPanel";
import ChangePanel, { fmt } from "./ChangePanel";
import Chart from "./Chart";
import ExportPanel, { download } from "./ExportPanel";
import EventsPanel from "./EventsPanel";
import FieldPanel from "./FieldPanel";
import LandscapePanel from "./LandscapePanel";
import QualityPanel from "./QualityPanel";
import ThermalPanel, { useThermal } from "./ThermalPanel";
import { composeMap } from "../lib/mapexport";
import { cname, LangCtx, type Lang } from "./i18n";
import MapCanvas, { syncMaps } from "./MapCanvas";
import PixelPanel from "./PixelPanel";
import ValidationPanel from "./ValidationPanel";
import WaybackPanel from "./WaybackPanel";

type Mode = "rgb" | "class" | "change" | "binary" | "confidence" | "disagreement" | "index" | "heat";
type Tool = "inspect" | "distance" | "area" | "profile" | "box";
/** Workspaces, each with its own tools, so the panel stays uncluttered. */
const SPACES = [
  ["explore", "Jelajah", "Explore", [["map", "Peta", "Map"], ["pixel", "Piksel", "Pixel"], ["wayback", "Wayback", "Wayback"], ["aoi", "AOI bebas", "Any AOI"]]],
  ["changes", "Perubahan", "Change", [["change", "Dua tanggal", "Two dates"], ["events", "Peristiwa", "Events"]]],
  ["environment", "Lingkungan", "Environment", [["landscape", "Lanskap", "Landscape"], ["thermal", "Suhu", "Heat"], ["coast", "Pantai", "Coast"], ["water", "Genangan", "Water"]]],
  ["verify", "Validasi", "Verify", [["valid", "Akurasi", "Accuracy"], ["field", "Lapangan", "Field"], ["quality", "Mutu citra", "Image quality"]]],
  ["output", "Hasil", "Output", [["export", "Ekspor", "Export"], ["about", "Data", "Data"]]],
] as const;

export default function App() {
  const [lang, setLang] = useState<Lang>("id");
  const t = useCallback((i: string, e: string) => (lang === "id" ? i : e), [lang]);
  const [light, setLight] = useState(false);
  const [classes, setClasses] = useState<ClassDef[]>([]);
  const [cases, setCases] = useState<{ id: string; name: string }[]>([]);
  const [live, setLive] = useState<Dataset | null>(null);
  const [ds, setDs] = useState<Dataset | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<string>("map");
  const [open, setOpen] = useState(true);
  const [year, setYear] = useState(2026), [yearA, setYearA] = useState(2019);
  const [la, setLa] = useState<YearLayer | null>(null), [lb, setLb] = useState<YearLayer | null>(null);
  const [mode, setMode] = useState<Mode>("class");
  const [index, setIndex] = useState("NDVI");
  const [opacity, setOpacity] = useState(0.75);
  const [threshold, setThreshold] = useState(0.6);
  const [persist, setPersist] = useState(true);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState<Tool>("inspect");
  const [line, setLine] = useState<[number, number][]>([]);
  const [points, setPoints] = useState<[number, number][]>([]);
  const [box, setBox] = useState<Box | null>(null);
  const [center, setCenter] = useState<[number, number]>([110.415, -6.99]);
  const [release, setRelease] = useState<Release | null>(null);
  const [swipe, setSwipe] = useState<null | { kind: "s2" } | { kind: "wayback"; a: Release; b: Release }>(null);
  const [terrain, setTerrain] = useState(false), [exag, setExag] = useState(1.5), [orbit, setOrbit] = useState(false);
  const [elev, setElev] = useState<[number, number][] | null>(null);
  const [hist, setHist] = useState<number[] | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [fragment, setFragment] = useState<string | null>(null);
  const [ring, setRing] = useState<[number, number][] | null>(null);
  const thermal = useThermal(ds);
  const [extra, setExtra] = useState<{ url: string | null; lines: GeoJSON.FeatureCollection | null }>({ url: null, lines: null });
  const onLayers = useCallback((url: string | null, lines: GeoJSON.FeatureCollection | null) => setExtra({ url, lines }), []);
  const extraTab = tab === "coast" || tab === "water";
  useEffect(() => { if (extraTab) setMode("rgb"); }, [extraTab]);   // overlays are read against true colour
  const space = SPACES.find((w) => w[3].some((x) => x[0] === tab)) ?? SPACES[0];

  useEffect(() => { document.documentElement.dataset.theme = light ? "light" : "dark"; }, [light]);
  useEffect(() => {
    loadClasses().then(setClasses).catch((e) => setError(String(e)));
    json<any[]>("/data/index.json").then((c) => { setCases(c); if (c[0]) select(c[0].id); }).catch((e) => setError(String(e)));
  }, []);

  function show(d: Dataset) {
    setDs(d); setYear(d.years[d.years.length - 1]); setYearA(d.years[0]); setCenter(d.center);
    setPoints([]); setLine([]); setBox(null); setRelease(null); setSwipe(null); setRing(null); setFragment(null); if (d.source !== "precomputed") setMode((m) => (m === "heat" ? "class" : m)); setLa(null); setLb(null); setError("");
  }
  function select(id: string) {
    if (id === "aoi" && live) return show(live);
    loadDataset(id).then(show).catch((e) => setError(String(e)));
  }

  useEffect(() => { let on = true; if (ds && ds.years.includes(year)) ds.load(year).then((l) => on && setLb(l)).catch((e) => setError(String(e))); return () => { on = false; }; }, [ds, year]);
  useEffect(() => { let on = true; if (ds && ds.years.includes(yearA)) ds.load(yearA).then((l) => on && setLa(l)).catch((e) => setError(String(e))); return () => { on = false; }; }, [ds, yearA]);

  // persistence: the neighbouring year must agree with each end date
  const [na, setNa] = useState<YearLayer | null>(null), [nb, setNb] = useState<YearLayer | null>(null);
  useEffect(() => {
    let on = true; setNa(null); setNb(null);
    if (!ds || !persist || ds.years.length < 4) return;
    const i = ds.years.indexOf(yearA), j = ds.years.indexOf(year);
    if (i < 0 || j < 0) return;
    const a2 = ds.years[i < j ? Math.min(i + 1, ds.years.length - 1) : Math.max(i - 1, 0)];
    const b0 = ds.years[i < j ? Math.max(j - 1, 0) : Math.min(j + 1, ds.years.length - 1)];
    Promise.all([ds.load(a2), ds.load(b0)]).then(([x, y]) => { if (on) { setNa(x); setNb(y); } });
    return () => { on = false; };
  }, [ds, year, yearA, persist]);

  const usePersist = persist && !!ds && ds.years.length >= 4 && Math.abs(ds.years.indexOf(year) - ds.years.indexOf(yearA)) >= 3;
  const ha = ds ? pixelHa(ds.grid.res, ds.center[1]) : 0;
  const mask = useMemo(() => la && lb && la.cls.length === lb.cls.length && (!usePersist || (na && nb))
    ? changeMask({ a: la.cls, b: lb.cls, confA: la.conf, confB: lb.conf, threshold, a2: usePersist ? na!.cls : undefined, b0: usePersist ? nb!.cls : undefined })
    : null, [la, lb, na, nb, threshold, usePersist]);
  const mapHa = useMemo(() => (lb ? areas(lb.cls, ha) : new Array(N_CLASSES).fill(0)), [lb, ha]);

  const overlay = useMemo(() => {
    if (!ds || !lb || !classes.length || lb.cls.length !== ds.grid.width * ds.grid.height) return null;
    if (mode === "rgb") return null;
    if (mode === "heat") return ds.source === "precomputed" ? `/data/${ds.id}/${year}_heat.webp` : null;
    if (mode === "class") return classMap(ds.grid, lb, classes, hidden, threshold);
    if (mode === "confidence") return scalarMap(ds.grid, (i) => (lb.cls[i] < N_CLASSES ? lb.conf[i] / 255 : null), 0.3, 1);
    if (mode === "disagreement") return scalarMap(ds.grid, (i) => (lb.cls[i] < N_CLASSES ? lb.dis[i] / 255 : null), 0, 0.67);
    if (mode === "index") return scalarMap(ds.grid, (i) => indexValue(ds.grid, lb, i, index), -0.5, 0.9);
    return mask ? changeMap(ds.grid, mask, lb.cls, classes, mode === "binary") : null;
  }, [ds, lb, year, classes, mode, hidden, threshold, index, mask]);

  useEffect(() => {
    if (mode !== "index" || !ds || !lb) return setHist(null);
    const h = new Array(40).fill(0);
    for (let i = 0; i < lb.cls.length; i += 4) { const v = indexValue(ds.grid, lb, i, index); if (v !== null) h[Math.max(0, Math.min(39, Math.floor((v + 1) * 20)))]++; }
    setHist(h);
  }, [mode, index, lb, ds]);

  useEffect(() => {
    if (!playing || !ds) return;
    const id = setInterval(() => setYear((y) => ds.years[(ds.years.indexOf(y) + 1) % ds.years.length]), 1600);
    return () => clearInterval(id);
  }, [playing, ds]);

  useEffect(() => {
    if (!orbit) return;
    let id = 0;
    const spin = () => { const m = mapRef.current; if (m) m.setBearing(m.getBearing() + 0.15); id = requestAnimationFrame(spin); };
    id = requestAnimationFrame(spin);
    return () => cancelAnimationFrame(id);
  }, [orbit]);

  useEffect(() => { setElev(null); let on = true; if (tool === "profile" && line.length >= 2) profile(line).then((p) => on && setElev(p)).catch(() => {}); return () => { on = false; }; }, [tool, line]);

  function click(lon: number, lat: number) {
    if (tool === "inspect") {
      setPoints((p) => [...p.slice(-2), [lon, lat]]);
      if (ds && tab !== "field" && pixelAt(ds.grid, lon, lat) >= 0) { setTab("pixel"); setOpen(true); }
    } else if (tool === "box") {
      if (line.length === 1) {
        const [a] = line;
        setBox([Math.min(a[0], lon), Math.min(a[1], lat), Math.max(a[0], lon), Math.max(a[1], lat)]);
        setLine([]); setTool("inspect");
      } else setLine([[lon, lat]]);
    } else setLine((l) => [...l, [lon, lat]]);
  }

  const images = useMemo(() => {
    const out = [];
    if (lb && !release) out.push({ id: "rgb", url: lb.rgbUrl, opacity: 1 });
    if (fragment && tab === "landscape") out.push({ id: "overlay", url: fragment, opacity });
    else if (extraTab) { if (extra.url) out.push({ id: "overlay", url: extra.url, opacity }); }
    else if (overlay) out.push({ id: "overlay", url: overlay, opacity });
    return out;
  }, [lb, overlay, fragment, tab, opacity, release, extra, extraTab]);

  const shape: [number, number][] = ring && tab === "events" ? ring : box ? [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] : line;
  const measure = tool === "distance" && line.length > 1 ? `${fmt(line.slice(1).reduce((s, p, i) => s + haversine(line[i], p), 0) / 1000, 2)} km`
    : tool === "area" && line.length > 2 ? `${fmt(ringHa(line), 1)} ha` : "";

  async function mapPng() {
    if (!ds || !lb) return;
    const heat = mode === "heat";
    const legend = mode === "class" || mode === "change" ? classes.filter((c) => mapHa[c.id] > 0).map((c) => ({ color: c.color, label: cname(lang, c) }))
      : mode === "binary" ? [{ color: "#ff3bd4", label: t("kandidat perubahan", "candidate change") }]
      : heat && thermal ? thermal.colour_stops.map(([v, c]) => ({ color: `rgb(${c.join(",")})`, label: `${v > 0 ? "+" : ""}${v} °C` }))
      : mode === "rgb" ? [] : [{ color: "#440154", label: t("rendah", "low") }, { color: "#21918c", label: t("sedang", "medium") }, { color: "#fde725", label: t("tinggi", "high") }];
    const dates = ds.perYear.find((p) => p.year === year)?.scenes.map((s) => s.datetime.slice(0, 10)).sort() ?? [];
    const titles: Record<Mode, string> = { rgb: t("Citra Sentinel-2", "Sentinel-2 image"), class: t("Tutupan lahan", "Land cover"), change: t("Kandidat perubahan", "Candidate change"), binary: t("Kandidat perubahan", "Candidate change"),
      confidence: t("Keyakinan model", "Model confidence"), disagreement: t("Ketidaksepakatan model", "Model disagreement"), index: index, heat: t("Anomali suhu permukaan", "Surface temperature anomaly") };
    try {
      const blob = await composeMap({ title: `${titles[mode]} ${mode === "change" || mode === "binary" ? `${yearA}–${year}` : year}, ${ds.name}`,
        subtitle: `${heat ? "Landsat 8/9 ST, 30 m grid (~100 m native)" : `Sentinel-2 L2A median composite, 10 m, ${dates[0] ?? ""} – ${dates.at(-1) ?? ""}`}${mode === "class" ? t(" · arsir = keyakinan rendah", " · hatched = low confidence") : ""}`,
        layers: [{ url: lb.rgbUrl, opacity: 1 }, ...(overlay ? [{ url: overlay, opacity }] : [])], width: ds.grid.width, height: ds.grid.height,
        metresPerPixel: Math.sqrt(ha * 1e4), corners: ds.grid.corners, legend,
        sources: ["Contains modified Copernicus Sentinel data" + (heat ? "; Landsat courtesy of USGS" : ""), "TERRA CHRONOS AI: model estimates, not field-verified"] });
      download(`terra_${ds.id}_${year}_${mode}.png`, blob);
    } catch (e) { setError(String(e)); }
  }
  const onMain = useCallback((m: maplibregl.Map) => { mapRef.current = m; }, []);

  return (<LangCtx.Provider value={lang}><div className="shell">
    <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
      <strong style={{ color: "var(--gold)" }}>TERRA CHRONOS AI</strong>
      <span className="muted text-xs hidden md:inline">See the Earth Change. Understand Why.</span>
      <select className="field ml-auto" value={ds?.id ?? ""} onChange={(e) => select(e.target.value)} aria-label="Study area">
        {cases.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}{live && <option value="aoi">{live.name}</option>}
      </select>
      <button className="btn" onClick={() => setLang(lang === "id" ? "en" : "id")}>{lang.toUpperCase()}</button>
      <button className="btn" onClick={() => setLight(!light)} aria-label="theme">{light ? "☾" : "☀"}</button>
      <button className="btn" onClick={() => setOpen(!open)}>{open ? t("Tutup panel", "Hide panel") : t("Panel", "Panel")}</button>
    </header>
    {error && <p role="alert" className="px-3 py-1" style={{ background: "#7a2b1b", color: "#fff" }}>{error}</p>}
    <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b text-sm" style={{ borderColor: "var(--line)" }}>
      <select className="field" value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label="layer">
        <option value="rgb">{t("Citra asli", "Original image")}</option><option value="class">{t("Klasifikasi", "Land cover")}</option>
        <option value="change">{t("Perubahan (kelas baru)", "Change (new class)")}</option><option value="binary">{t("Perubahan (biner)", "Change (binary)")}</option>
        {ds?.source === "precomputed" && <option value="heat">{t("Suhu permukaan", "Surface temperature")}</option>}<option value="confidence">{t("Keyakinan", "Confidence")}</option><option value="disagreement">{t("Ketidaksepakatan", "Disagreement")}</option><option value="index">{t("Indeks spektral", "Spectral index")}</option>
      </select>
      {mode === "index" && <select className="field" value={index} onChange={(e) => setIndex(e.target.value)}>{Object.keys(INDICES).map((n) => <option key={n}>{n}</option>)}</select>}
      <label>{t("Opasitas", "Opacity")} <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} /></label>
      <label>{t("Ambang", "Threshold")} <input type="range" min={0} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(+e.target.value)} /> {threshold.toFixed(2)}</label>
      <button className={`btn ${swipe ? "on" : ""}`} onClick={() => setSwipe(swipe ? null : { kind: "s2" })}>Swipe</button>
      <button className={`btn ${terrain ? "on" : ""}`} onClick={() => { setTerrain(!terrain); setOrbit(false); }}>3D</button>
      {terrain && <><button className={`btn ${orbit ? "on" : ""}`} onClick={() => setOrbit(!orbit)}>Orbit</button>
        <label>{t("Eksagerasi vertikal", "Vertical exaggeration")} ×{exag} <input type="range" min={1} max={5} step={0.5} value={exag} onChange={(e) => setExag(+e.target.value)} /></label></>}
      <select className="field" value={tool} onChange={(e) => { setTool(e.target.value as Tool); setLine([]); }} aria-label="tool">
        <option value="inspect">{t("Inspeksi", "Inspect")}</option><option value="distance">{t("Ukur jarak", "Distance")}</option>
        <option value="area">{t("Ukur luas", "Area")}</option><option value="profile">{t("Profil elevasi", "Elevation profile")}</option><option value="box">{t("Kotak AOI", "AOI box")}</option>
      </select>
      {measure && <b>{measure}</b>}{line.length > 0 && <button className="btn" onClick={() => setLine([])}>{t("Hapus", "Clear")}</button>}
    </div>
    <div className="main">
      {swipe && ds && la && lb ? <Swipe ds={ds} classes={classes} a={la} b={lb} mode={mode} hidden={hidden} threshold={threshold} opacity={opacity} wayback={swipe.kind === "wayback" ? swipe : null} /> :
        <MapCanvas center={center} corners={ds?.grid.corners} images={images} tiles={release?.tiles} terrain={terrain ? exag : null} line={shape} closed={!!box || tool === "area" || shape === ring} dots={shape !== ring} geo={extraTab ? extra.lines : null}
          marker={points.length ? points[points.length - 1] : null} onClick={click} onMap={onMain}>
          {ds && <div className="float" style={{ left: 8, top: 8, maxWidth: 230, fontSize: 12 }}>
            {release ? <b>Wayback {release.date}</b> : <><b>Sentinel-2 {year}</b> · 10 m<br />{(() => { const d = ds.perYear.find((p) => p.year === year)?.scenes.map((s) => s.datetime.slice(0, 10)).sort(); return d ? <span className="muted">{t("komposit", "composite")} {d[0]} – {d[d.length - 1]}</span> : null; })()}</>}
            {(mode === "class" || mode === "change") && <details className="mt-1" open={window.innerWidth > 700}><summary className="cursor-pointer">{t("Legenda", "Legend")}</summary>{classes.filter((c) => mapHa[c.id] > 0).map((c) => <label key={c.id} className="flex items-center gap-1">
              <input type="checkbox" checked={!hidden.has(c.id)} onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} />
              <span style={{ background: c.color }} className="inline-block w-3 h-3" />{cname(lang, c)} <span className="muted ml-auto">{fmt(mapHa[c.id])} ha</span></label>)}
              {mode === "class" && <p className="muted">▨ {t("arsir = keyakinan rendah", "hatched = low confidence")}</p>}</details>}
            {(mode === "confidence" || mode === "disagreement" || mode === "index") && <div className="mt-1"><div style={{ height: 8, background: "linear-gradient(90deg,#440154,#3b528b,#21918c,#5ec962,#fde725)" }} />
              <div className="flex justify-between"><span>{mode === "index" ? "-0.5" : mode === "confidence" ? "0.3" : "0"}</span><span>{mode === "index" ? "0.9" : mode === "confidence" ? "1.0" : "0.67"}</span></div></div>}
            {mode === "heat" && <div className="mt-1"><div style={{ height: 8, background: "linear-gradient(90deg,rgb(33,102,172),rgb(146,197,222),rgb(247,247,247),rgb(244,165,130),rgb(178,24,43))" }} />
              <div className="flex justify-between"><span>−8</span><span>0</span><span>+8 °C</span></div><p className="muted">{t("relatif terhadap vegetasi", "relative to vegetation")}</p></div>}
            {mode === "binary" && <p><span className="inline-block w-3 h-3" style={{ background: "#ff3bd4" }} /> {t("kandidat perubahan", "candidate change")}</p>}
          </div>}
          {elev && <div className="float" style={{ left: 8, right: 8, bottom: 28 }}><Chart height={150} option={{ grid: { left: 44, right: 8, top: 18, bottom: 22 }, tooltip: { trigger: "axis" }, xAxis: { type: "value", name: "km" }, yAxis: { type: "value", name: "m", scale: true }, series: [{ type: "line", showSymbol: false, data: elev, areaStyle: { opacity: 0.25 } }] }} /></div>}
        </MapCanvas>}
      <aside className={`aside ${open ? "" : "closed"}`}>
        <nav className="py-2 sticky top-0 z-10" style={{ background: "var(--panel)" }}>
          <div className="flex flex-wrap gap-1" role="tablist">{SPACES.map(([k, i, e, tools]) => <button key={k} role="tab" aria-selected={space[0] === k} className={`btn ${space[0] === k ? "on" : ""}`} onClick={() => setTab(tools[0][0])}>{t(i, e)}</button>)}</div>
          <div className="flex flex-wrap gap-1 mt-1 text-xs">{space[3].map(([k, i, e]) => <button key={k} className="px-2 py-1" style={{ borderBottom: `2px solid ${tab === k ? "var(--gold)" : "transparent"}` }} onClick={() => setTab(k)}>{t(i, e)}</button>)}</div>
        </nav>
        {!ds && <p>{t("Memuat data…", "Loading data…")}</p>}
        {ds && ["map", "pixel", "change", "landscape", "thermal", "water", "quality", "valid", "field"].includes(tab) && <div className="flex flex-wrap items-center gap-2">
          <label>{t("Sebelum", "Before")} <select className="field" value={yearA} onChange={(e) => setYearA(+e.target.value)}>{ds.years.map((y) => <option key={y}>{y}</option>)}</select></label>
          <label>{t("Sesudah", "After")} <select className="field" value={year} onChange={(e) => setYear(+e.target.value)}>{ds.years.map((y) => <option key={y}>{y}</option>)}</select></label>
          <button className={`btn ${playing ? "on" : ""}`} onClick={() => setPlaying(!playing)}>{playing ? "⏸" : "▶"} {t("Animasi", "Animate")}</button>
          <input className="w-full" type="range" min={0} max={ds.years.length - 1} value={Math.max(0, ds.years.indexOf(year))} onChange={(e) => setYear(ds.years[+e.target.value])} aria-label="timeline" />
          <label className="text-xs w-full"><input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} /> {t("Filter persistensi (perlu jarak ≥3 tahun observasi)", "Persistence filter (needs ≥3 observation years apart)")}{usePersist ? " ✓" : ""}</label>
        </div>}
        {ds && tab === "map" && <div>
          <h2>{t("Ringkasan", "Summary")} {year}</h2>
          {(() => { const p = ds.perYear.find((x) => x.year === year); return p ? <table><tbody>
            <tr><td>{t("Piksel valid", "Valid pixels")}</td><td>{fmt(p.valid_pct, 1)}%</td></tr>
            <tr><td>{t("Rata-rata observasi jernih", "Mean clear observations")}</td><td>{fmt(p.mean_clear_obs, 1)}</td></tr>
            <tr><td>{t("Rata-rata keyakinan", "Mean confidence")}</td><td>{fmt(p.mean_confidence, 3)}</td></tr>
            <tr><td>{t("Piksel keyakinan < 0,6", "Pixels below 0.6")}</td><td>{fmt(p.low_confidence_pct, 1)}%</td></tr></tbody></table> : null; })()}
          {hist && <><h2>Histogram {index}</h2><p className="muted text-xs">{INDICES[index].formula} · {INDICES[index].bands}</p>
            <Chart height={160} option={{ grid: { left: 36, right: 8, top: 8, bottom: 22 }, xAxis: { type: "category", data: hist.map((_, i) => (i / 20 - 1).toFixed(2)) }, yAxis: { type: "value" }, series: [{ type: "bar", data: hist }] }} /></>}
          <h2>{t("Citra penyusun", "Scenes used")} {year}</h2>
          <table><thead><tr><th>{t("Tanggal", "Date")}</th><th>{t("Satelit", "Satellite")}</th><th>{t("Awan ubin", "Tile cloud")}</th><th>{t("Jernih AOI", "AOI clear")}</th></tr></thead>
            <tbody>{ds.perYear.find((x) => x.year === year)?.scenes.slice().sort((a, b) => a.datetime.localeCompare(b.datetime)).map((s) => <tr key={s.id}><td>{s.datetime.slice(0, 10)}</td><td>{s.platform}</td><td>{fmt(s.cloud)}%</td><td>{fmt(s.clear * 100)}%</td></tr>)}</tbody></table>
        </div>}
        {ds && tab === "change" && (la && lb && mask ? <ChangePanel ds={ds} classes={classes} a={la} b={lb} mask={mask} ha={ha} /> : <p>…</p>)}
        {ds && tab === "pixel" && <PixelPanel ds={ds} classes={classes} points={points} year={year} />}
        {tab === "wayback" && <WaybackPanel point={points[points.length - 1] ?? ds?.center ?? center} active={release} onPick={(r) => { setRelease(r); setSwipe(null); setMode("rgb"); }} onCompare={(a, b) => setSwipe({ kind: "wayback", a, b })} />}
        <div hidden={tab !== "aoi"}><AoiPanel box={box} setBox={setBox} drawing={tool === "box"} startDraw={() => { setTool("box"); setLine([]); setBox(null); setSwipe(null); }} goTo={setCenter} onResult={(d) => { const b = box; setLive(d); show(d); setBox(b); }} /></div>
        {ds && tab === "valid" && <ValidationPanel ds={ds} classes={classes} layer={lb} mapHa={mapHa} onGoto={(p) => { setCenter(p); setPoints([p]); setSwipe(null); mapRef.current?.jumpTo({ center: p, zoom: 17 }); setMode("rgb"); }} />}
        {ds && tab === "export" && <ExportPanel ds={ds} classes={classes} mapPng={mapPng} />}
        {ds && tab === "events" && <EventsPanel ds={ds} classes={classes} onShow={(r, c, e) => { setRing(r); setSwipe(null); setRelease(null); setYearA(e.last_before); setYear(e.first_after); setMode("rgb"); setCenter(c); mapRef.current?.jumpTo({ center: c, zoom: 15 }); }} />}
        {ds && tab === "landscape" && <LandscapePanel key={ds.id} ds={ds} classes={classes} layer={lb} onOverlay={setFragment} />}
        {ds && tab === "thermal" && <ThermalPanel ds={ds} classes={classes} data={thermal} year={year} showing={mode === "heat"} onShow={() => { setSwipe(null); setRelease(null); setMode(mode === "heat" ? "class" : "heat"); }} />}
        {ds && tab === "coast" && <CoastPanel ds={ds} onLayers={onLayers} onGoto={(p) => { setCenter(p); setSwipe(null); mapRef.current?.jumpTo({ center: p, zoom: 15 }); }} />}
        {ds && tab === "water" && <WaterPanel ds={ds} year={year} onLayers={onLayers} />}
        {ds && tab === "quality" && <QualityPanel ds={ds} year={year} />}
        {ds && tab === "field" && <FieldPanel ds={ds} classes={classes} layer={lb} point={points[points.length - 1] ?? null} onGoto={(p) => { setCenter(p); setPoints([p]); setSwipe(null); mapRef.current?.jumpTo({ center: p, zoom: 16 }); }} />}
        {tab === "about" && <About />}
      </aside>
    </div>
  </div></LangCtx.Provider>);

  function About() {
    return (<div>
      <h2>{t("Sumber data dan lisensi", "Data sources and licences")}</h2>
      <ul className="list-disc pl-4">
        <li>Copernicus Sentinel-2 L2A: <a href="https://registry.opendata.aws/sentinel-2-l2a-cogs/">AWS Open Data / Element 84</a></li>
        <li><a href="https://esa-worldcover.org">ESA WorldCover</a> 2020/2021, CC BY 4.0 ({t("label lemah untuk latih dan uji", "weak labels for training and testing")})</li>
        <li>USGS Landsat 8/9 Collection 2 Level-2 ({t("suhu permukaan, lewat Microsoft Planetary Computer", "surface temperature, via Microsoft Planetary Computer")})</li>
        <li>Copernicus Sentinel-1 RTC ({t("radar, lewat Microsoft Planetary Computer", "radar, via Microsoft Planetary Computer")})</li>
        <li><a href="https://livingatlas.arcgis.com/wayback/">Esri Wayback</a> ({t("tampilan saja", "display only")})</li>
        <li>AWS Terrain Tiles (SRTM, {t("dan lainnya", "and others")})</li>
      </ul>
      <h2>{t("Belum tersedia", "Not yet available")}</h2>
      <p className="muted">PIKSEL, Planet, OpenAerialMap, Maxar, CesiumJS, {t("peta banjir terverifikasi, hidrologi, karbon, ramalan, skenario, pemantauan otomatis, model fondasi. Lihat matriks fitur di repositori.", "verified flood mapping, hydrology, carbon, forecasting, scenarios, automated monitoring, foundation models. See the feature matrix in the repository.")}</p>
    </div>);
  }
}

function Swipe({ ds, classes, a, b, mode, hidden, threshold, opacity, wayback }:
  { ds: Dataset; classes: ClassDef[]; a: YearLayer; b: YearLayer; mode: Mode; hidden: Set<number>; threshold: number; opacity: number; wayback: { a: Release; b: Release } | null }) {
  const [x, setX] = useState(50);
  const maps = useRef<maplibregl.Map[]>([]);
  const reg = (i: number) => (m: maplibregl.Map) => { maps.current[i] = m; if (maps.current[0] && maps.current[1]) syncMaps(maps.current[0], maps.current[1]); };
  const side = (l: YearLayer) => wayback ? [] : [{ id: "rgb", url: l.rgbUrl, opacity: 1 },
    ...(mode === "rgb" ? [] : [{ id: "overlay", url: classMap(ds.grid, l, classes, hidden, threshold), opacity }])];
  const left = useMemo(() => side(a), [a, mode, hidden, threshold, opacity, wayback]);
  const right = useMemo(() => side(b), [b, mode, hidden, threshold, opacity, wayback]);
  return (<div className="mapwrap">
    <div style={{ position: "absolute", inset: 0, display: "flex" }}><MapCanvas center={ds.center} corners={ds.grid.corners} images={left} tiles={wayback?.a.tiles} onMap={reg(0)} /></div>
    <div style={{ position: "absolute", inset: 0, display: "flex", clipPath: `inset(0 0 0 ${x}%)` }}><MapCanvas center={ds.center} corners={ds.grid.corners} images={right} tiles={wayback?.b.tiles} onMap={reg(1)} /></div>
    <div style={{ position: "absolute", top: 0, bottom: 0, left: `${x}%`, width: 2, background: "#DAB66B", pointerEvents: "none" }} />
    <div className="float" style={{ left: 8, top: 8 }}>{wayback ? `Rilis ${wayback.a.date}` : `${a.year}`}</div>
    <div className="float" style={{ right: 52, top: 8 }}>{wayback ? `Rilis ${wayback.b.date}` : `${b.year}`}</div>
    <input type="range" min={0} max={100} value={x} onChange={(e) => setX(+e.target.value)} aria-label="swipe" style={{ position: "absolute", left: 0, right: 0, bottom: 34, width: "100%", zIndex: 6 }} />
  </div>);
}
