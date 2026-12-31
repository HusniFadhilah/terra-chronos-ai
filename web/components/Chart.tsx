"use client";
import * as echarts from "echarts";
import { useEffect, useRef } from "react";

export default function Chart({ option, height = 220 }: { option: echarts.EChartsOption; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dark = document.documentElement.dataset.theme !== "light";
    const c = echarts.init(el.current!, dark ? "dark" : undefined);
    c.setOption({ backgroundColor: "transparent", animationDuration: 300, ...option });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current!);
    return () => { ro.disconnect(); c.dispose(); };
  }, [option]);
  return <div ref={el} style={{ width: "100%", height }} />;
}
