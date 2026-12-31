/** Publication map (PNG) composed from the data layers: title, legend, scale bar, north arrow, corners, sources. */
export type MapSpec = {
  title: string; subtitle: string; layers: { url: string; opacity: number }[];
  width: number; height: number; metresPerPixel: number; corners: [number, number][];
  legend: { color: string; label: string }[]; sources: string[];
};

const load = (url: string) => new Promise<HTMLImageElement>((ok, no) => {
  const im = new Image();
  im.onload = () => ok(im); im.onerror = () => no(new Error(`image ${url.slice(0, 60)}`)); im.src = url;
});

/** A round scale-bar length (m) that is at most `max` metres. */
export function niceLength(max: number) {
  const p = 10 ** Math.floor(Math.log10(max));
  return [5, 2, 1].map((k) => k * p).find((v) => v <= max) ?? p;
}

export async function composeMap(s: MapSpec, scale = 2): Promise<Blob> {
  const images = await Promise.all(s.layers.map((l) => load(l.url)));
  const W = s.width * scale, H = s.height * scale, u = W / 1000;   // layout unit
  const pad = 24 * u, head = 80 * u, side = 250 * u, foot = (40 + 22 * s.sources.length) * u;
  const cv = document.createElement("canvas");
  cv.width = Math.round(W + side + pad * 3); cv.height = Math.round(H + head + foot + pad);
  const g = cv.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
  const text = (t: string, x: number, y: number, size: number, weight = 400, color = "#111") => {
    g.fillStyle = color; g.font = `${weight} ${size * u}px system-ui, sans-serif`; g.fillText(t, x, y);
  };
  text(s.title, pad, 36 * u, 28, 700); text(s.subtitle, pad, 64 * u, 17, 400, "#444");
  g.imageSmoothingEnabled = false;
  images.forEach((im, i) => { g.globalAlpha = s.layers[i].opacity; g.drawImage(im, pad, head, W, H); });
  g.globalAlpha = 1; g.strokeStyle = "#111"; g.lineWidth = 1.5 * u; g.strokeRect(pad, head, W, H);

  const x = pad * 2 + W;
  let y = head + 16 * u;
  text("Legend / Legenda", x, y, 16, 700); y += 14 * u;
  for (const l of s.legend) {
    g.fillStyle = l.color; g.fillRect(x, y, 20 * u, 14 * u);
    text(l.label, x + 28 * u, y + 12 * u, 14); y += 24 * u;
  }
  // north arrow (the Web Mercator grid is north-up)
  y += 24 * u; text("N", x + 6 * u, y, 18, 700); y += 8 * u;
  g.fillStyle = "#111"; g.beginPath();
  g.moveTo(x + 13 * u, y); g.lineTo(x + 25 * u, y + 34 * u); g.lineTo(x + 13 * u, y + 26 * u); g.lineTo(x + 1 * u, y + 34 * u); g.fill();
  y += 70 * u;
  const metres = niceLength(s.metresPerPixel * s.width * (side / W) * 0.9);
  const len = (metres / s.metresPerPixel) * scale;
  g.fillRect(x, y, len / 2, 8 * u); g.strokeRect(x, y, len, 8 * u);
  text("0", x, y + 26 * u, 13); text(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, x + len - 22 * u, y + 26 * u, 13);

  const [nw, , se] = s.corners;
  let fy = head + H + 22 * u;
  text(`NW ${nw[1].toFixed(4)}, ${nw[0].toFixed(4)}   SE ${se[1].toFixed(4)}, ${se[0].toFixed(4)}   (EPSG:4326; grid EPSG:3857)`, pad, fy, 13, 400, "#333");
  for (const line of s.sources) { fy += 22 * u; text(line, pad, fy, 13, 400, "#555"); }
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error("PNG encoding failed"))), "image/png"));
}
