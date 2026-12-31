"use client";
import dynamic from "next/dynamic";
const App = dynamic(() => import("../components/App"), { ssr: false, loading: () => <p className="p-6">Memuat…</p> });
export default function Page() { return <App />; }
