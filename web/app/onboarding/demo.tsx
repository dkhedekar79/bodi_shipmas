import { useEffect, useRef, useState } from "react";

// Start just inside each cut so seeking never shows the preceding frame.
const chapters = [
  { at: 0, title: "Plan a session" },
  { at: 12.75, title: "Phone and Chrome" },
  { at: 18.96, title: "Chat and browser tasks" },
  { at: 30.75, title: "Distraction blocking" },
  { at: 34.67, title: "Bodi Vision" },
  { at: 44.59, title: "Questions and diagrams" },
  { at: 48.8, title: "Activity and breaks" },
  { at: 57.59, title: "Planner" },
  { at: 61.09, title: "Progress and history" },
  { at: 67.38, title: "Group challenges" },
  { at: 76.96, title: "Devices and integrations" },
  { at: 88.67, title: "Rules and personality" },
];

export default function Demo({ onClose, onSkip }: { onClose: () => void; onSkip?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const caption = useRef<HTMLParagraphElement>(null);
  const [chapter, setChapter] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const player = dialog.current!;
    const film = video.current!;
    const track = film.textTracks[0];
    const strip = caption.current!;
    // Keep captions clear of the app and playback controls at phone widths.
    // In native fullscreen the video is the only visible element.
    const update = () => {
      strip.hidden = track.mode === "showing";
      strip.textContent = (track.activeCues?.[0] as VTTCue | undefined)?.text ?? "";
    };
    const fullscreen = () => { track.mode = "showing"; };
    const inline = () => { track.mode = "hidden"; };
    const sync = () => { if (document.fullscreenElement === film) fullscreen(); else inline(); };
    player.showModal();
    inline();
    update();
    track.addEventListener("cuechange", update);
    film.textTracks.addEventListener("change", update);
    document.addEventListener("fullscreenchange", sync);
    film.addEventListener("webkitbeginfullscreen", fullscreen);
    film.addEventListener("webkitendfullscreen", inline);
    return () => {
      track.removeEventListener("cuechange", update);
      film.textTracks.removeEventListener("change", update);
      document.removeEventListener("fullscreenchange", sync);
      film.removeEventListener("webkitbeginfullscreen", fullscreen);
      film.removeEventListener("webkitendfullscreen", inline);
      player.close();
    };
  }, []);

  function jump(index: number) {
    const film = video.current!;
    film.currentTime = chapters[index].at;
    setChapter(index);
    void film.play().catch(() => { /* Native controls remain available. */ });
  }

  return (
    <dialog className="onb-demo" ref={dialog} aria-labelledby="demo-title"
      onClose={event => { if (!event.currentTarget.open) onClose(); }}>
      <header>
        <h2 id="demo-title">Bodi demo</h2>
        <select aria-label="Jump to chapter" value={chapter} disabled={failed}
          onChange={event => jump(Number(event.target.value))}>
          {chapters.map(({ title, at }, i) =>
            <option value={i} key={title}>{Math.floor(at / 60)}:{String(Math.floor(at % 60)).padStart(2, "0")} · {title}</option>
          )}
        </select>
        <button type="button" aria-label="Close demo" onClick={() => dialog.current?.close()}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M4 4l12 12M4 16 16 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {failed ? (
        <p role="alert">The recording couldn’t load. <a className="link" href="/demo/tour.mp4">Open the video directly</a> or return to setup.</p>
      ) : (
        <video ref={video} src="/demo/tour.mp4" playsInline autoPlay muted controls
          aria-label="A walkthrough of Bodi using sample data"
          onTimeUpdate={({ currentTarget }) => {
            setChapter(chapters.filter(c => c.at <= currentTarget.currentTime).length - 1);
          }}
          onError={() => setFailed(true)}>
          <track kind="captions" srcLang="en" src="/demo/tour.en.vtt" label="English" />
        </video>
      )}
      {!failed && <p className="demo-caption" ref={caption} />}
      <footer>
        <span>Recorded with sample data</span>
        <button type="button" className="later" onClick={() => dialog.current?.close()}>Back to setup</button>
        {onSkip && <button type="button" className="btn-quiet" onClick={onSkip}>Continue without Chrome</button>}
      </footer>
    </dialog>
  );
}
