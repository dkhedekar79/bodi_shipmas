"use client";

import { useEffect, useRef, useState } from "react";

// Play inside the click gesture so mobile browsers can start the video inline.
// A blocked or stalled video must never keep someone in setup.
export function useLaunch() {
  const [launching, setLaunching] = useState(false);
  const film = useRef<HTMLVideoElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  async function play(preview = false) {
    const video = film.current;
    if (!video || video.error || stop.current) return;
    if (!preview && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setLaunching(true);
    await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        video.removeEventListener("ended", finish);
        video.removeEventListener("error", finish);
        video.pause();
        stop.current = null;
        resolve();
      };
      const timer = setTimeout(finish, 8000);
      stop.current = finish;
      video.addEventListener("ended", finish);
      video.addEventListener("error", finish);
      video.currentTime = 0;
      video.play().catch(finish);
    });
    setLaunching(false);
  }

  return { film, launching, play, skip: () => stop.current?.() };
}

export function Launch({ film, launching, skip }: ReturnType<typeof useLaunch>) {
  return (
    <>
      <div className="launch-view" aria-hidden="true">
        <video ref={film} muted playsInline preload="auto" poster="/orbit/harbor.webp" src="/orbit/ascent.mp4" />
      </div>
      {launching && <div className="launching" role="status">
        <span className="sr-only">Bodi is taking off</span>
        <button type="button" className="btn-quiet" onClick={skip}>Skip animation</button>
      </div>}
    </>
  );
}
