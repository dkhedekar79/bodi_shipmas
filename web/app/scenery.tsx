"use client";
import { useEffect, useRef } from "react";

export default function Scenery({ view }: { view?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cabin = view === "dashboard";
  const lunar = view === "planner";
  const space = cabin || lunar || view === "progress" || view === "lockin";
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
        if (generation === current && canvas.current && !media.matches) release = horizon(canvas.current,lunar,cabin);
      }).catch(() => { /* Keep the photographed backdrop. */ });
    };
    start();
    media.addEventListener("change",start);
    return () => { generation++; media.removeEventListener("change",start); release?.(); };
  }, [space,lunar,cabin]);
  return <div className="scenery" aria-hidden="true">
    {space ? <div className="space-frame">
      <div className={cabin ? "projection porthole" : "projection"}>
        <canvas ref={canvas}/>
        {cabin && <svg width="0" height="0"><defs>
          <clipPath id="glass" clipPathUnits="objectBoundingBox">
            <path transform="scale(.00119617 .00212314)" d="M481 47 L733 46 C778 46 808 78 807 123 L806 238 Q806 258 798 275 Q771 283 745 322 Q730 336 694 335 L449 335 Q370 334 369 248 L369 164 Q369 57 481 47Z"/>
          </clipPath>
        </defs></svg>}

      </div>
    </div> : <div className="night-sky"><i/><i/><i/></div>}
  </div>;
}
