"use client";
import { useEffect, useRef } from "react";

export default function Scenery({ view }: { view?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lunar = view === "planner";
  const space = view === "dashboard" || lunar;
  useEffect(() => {
    if (!space) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let release: (() => void) | undefined;
    let generation = 0;
    const start = () => {
      const current = ++generation;
      release?.();
      release = undefined;
      if (!media.matches) import("./orbit/horizon").then(({ horizon }) => {
        if (generation === current && canvas.current && !media.matches) release = horizon(canvas.current,lunar);
      }).catch(() => { /* The still horizon remains available without WebGL. */ });
    };
    start();
    media.addEventListener("change",start);
    return () => { generation++; media.removeEventListener("change",start); release?.(); };
  }, [space,lunar]);
  return <div className="scenery" aria-hidden="true">
    <div className="night-sky"><i/><i/><i/></div>
    {space && <div className="projection"><canvas ref={canvas}/></div>}
  </div>;
}
