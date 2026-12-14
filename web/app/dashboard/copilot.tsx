"use client";
import { useEffect, useRef } from "react";
import { type Live } from "../app-client";
import Chat from "../chat";

export default function Copilot({ live }: { live: Live }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    import("../orbit/copilot").then(({ copilot }) => {
      if (!disposed && canvas.current) stop = copilot(canvas.current);
    }).catch(() => { /* The transparent resting render remains clickable. */ });
    return () => { disposed = true; stop?.(); };
  }, []);
  return (
    <>
      <button className="copilot" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
        <canvas width={480} height={480} aria-hidden="true" ref={canvas} />
        <span>Ask Bodi</span>
      </button>
      <dialog className="tool-pane" ref={dialog} aria-label="Ask Bodi" onClick={e => {
        if (e.target === dialog.current) dialog.current?.close();
      }}>
        <button className="close-tool" aria-label="Close panel" onClick={() => dialog.current?.close()}>×</button>
        <Chat key={live.session.id} live={live}/>
      </dialog>
    </>
  );
}
