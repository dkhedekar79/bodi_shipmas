import { useState, type FormEvent, type RefObject } from "react";
import { api, ApiError } from "../lib-client";
import { MAX_VISION_PHOTO_CHARS, MAX_VISION_QUESTION } from "@/lib/vision-photo";

function capturePhoto(video: HTMLVideoElement | null) {
  const stream = video?.srcObject;
  const track = stream instanceof MediaStream ? stream.getVideoTracks()[0] : undefined;
  if (!video || !track || track.readyState !== "live" || !track.enabled || track.muted ||
      video.paused || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    throw new Error("Turn on or resume the camera and wait for the preview.");
  }

  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d");
  if (context && canvas.width && canvas.height) {
    // The live preview is mirrored for framing. Use the raw frame so handwriting reads normally.
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.72]) {
      const url = canvas.toDataURL("image/jpeg", quality);
      const photo = url.slice("data:image/jpeg;base64,".length);
      if (url.startsWith("data:image/jpeg;base64,") && photo.length <= MAX_VISION_PHOTO_CHARS) return photo;
    }
  }
  throw new Error("Couldn’t take a photo. Try again when the camera preview is ready.");
}

export default function AskPhoto({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = question.trim();
    if (!text || pending) return;
    setError("");
    setReply("");
    let photo: string;
    try {
      photo = capturePhoto(video.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t take a photo. Try again.");
      return;
    }
    setPending(true);
    try {
      const result = await api<{ reply: string }>("/api/vision/ask", {
        method: "POST", body: { question: text, photo },
      });
      setReply(result.reply);
    } catch (err) {
      const message = err instanceof ApiError && err.status === 429
        ? "Give Bodi a moment, then try again."
        : err instanceof ApiError && err.message !== err.code
          ? err.message
          : "Couldn’t get Bodi’s answer. Try again.";
      setError(message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel vision-ask" aria-labelledby="vision-ask-title">
      <h2 id="vision-ask-title">Ask Bodi about your work</h2>
      <p className="start-hint">Hold your notes or diagram up to the camera. Each question sends one photo to ElevenLabs.</p>
      <form onSubmit={ask}>
        <label className="field">
          Your question
          <input value={question} onChange={(event) => setQuestion(event.target.value)} required
            maxLength={MAX_VISION_QUESTION} placeholder="Is my diagram right?" readOnly={pending} />
        </label>
        <button className="btn-main" disabled={pending || !question.trim()}>Take photo &amp; ask</button>
      </form>
      <div className="vision-ask-reply" role="status">{pending ? "Bodi is looking at your photo…" : reply}</div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
