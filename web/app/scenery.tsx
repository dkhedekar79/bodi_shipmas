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
            <path transform="scale(.00119617 .00212314)" d="M705 0H836V405L487 377Q377 365 397 269C431 112 444 80 559 45Z"/>
          </clipPath>
        </defs></svg>}
        {lunar && <svg className="orbiter" viewBox="0 0 836 471">
          <defs><clipPath id="module">
            <path d="M523 145Q527 126 552 123L604 111L659 132L665 151L692 98L724 106L698 149L682 147L678 160L712 177L713 206L685 216L700 225L735 271L699 275L663 225L671 222L652 219L619 218L571 210L532 171Z"/>
          </clipPath></defs>
          <image href="/orbit/capsule.webp" width="836" height="471" clipPath="url(#module)"/>
        </svg>}
      </div>
    </div> : <div className="night-sky"><i/><i/><i/></div>}
  </div>;
}
