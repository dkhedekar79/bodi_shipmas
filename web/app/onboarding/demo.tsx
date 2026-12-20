import { useEffect, useRef, useState } from "react";
import "./demo.css";

const chapters = [
  { at: 0, title: "Plan a session" },
  { at: 14.4, title: "Open tabs and draft" },
  { at: 25.4, title: "Ask for an edit" },
  { at: 38, title: "Block a distraction" },
  { at: 57.67, title: "Browser controls" },
  { at: 72.87, title: "Bodi Vision" },
  { at: 86.87, title: "Questions and diagrams" },
  { at: 93.77, title: "Activity and breaks" },
  { at: 105.87, title: "Session recap" },
  { at: 112.97, title: "Progress and history" },
  { at: 120.57, title: "Group challenges" },
  { at: 133.67, title: "Planner" },
  { at: 140.67, title: "Devices and files" },
  { at: 147.67, title: "Classroom, Meet and Slack" },
  { at: 156.17, title: "Rules and personality" },
  { at: 164.67, title: "Start by text" },
];

export default function Demo({ onClose, onSkip, closeLabel = "Back to setup" }: { onClose: () => void; onSkip?: () => void; closeLabel?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const caption = useRef<HTMLParagraphElement>(null);
  const [chapter, setChapter] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const player = dialog.current!;
    const film = video.current!;
    film.defaultPlaybackRate = 2;
    film.playbackRate = 2;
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
        <p role="alert">The recording couldn’t load. <a className="link" href="/demo/tour.mp4">Open the video directly</a> or close this window.</p>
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
        <span>Every Bodi feature, no download needed · Sample data</span>
        <button type="button" className="later" onClick={() => dialog.current?.close()}>{closeLabel}</button>
        {onSkip && <button type="button" className="btn-quiet" onClick={onSkip}>Continue without Chrome</button>}
      </footer>
    </dialog>
  );
}
