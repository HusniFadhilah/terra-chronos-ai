import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata = { title: "TERRA CHRONOS AI", description: "See the Earth Change. Understand Why." };
export const viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (<html lang="id" data-theme="dark"><body>{children}</body></html>);
}
