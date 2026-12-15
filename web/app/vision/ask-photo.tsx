import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { api, ApiError } from "../lib-client";
import { MAX_VISION_PHOTO_CHARS, MAX_VISION_QUESTION, type VisionAnswer } from "@/lib/vision-photo";
import Diagram from "./diagram";
import { startVoice, type VoiceStatus } from "./voice";

function cameraIsReady(video: HTMLVideoElement | null): video is HTMLVideoElement {
  const stream = video?.srcObject;
  const track = stream instanceof MediaStream ? stream.getVideoTracks()[0] : undefined;
  return !!video && track?.readyState === "live" && track.enabled && !track.muted &&
    !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
}

const cameraOff = "Turn on or resume the camera and wait for the preview.";

function capturePhoto(video: HTMLVideoElement | null) {
  if (!cameraIsReady(video)) throw new Error(cameraOff);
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

const voiceLabels: Record<VoiceStatus, string> = {
  starting: "Starting the microphone…",
  listening: "Listening. Ask a question or say “stop listening.”",
  answering: "Microphone paused while Bodi answers.",
  speaking: "Bodi is reading the answer aloud.",
};

export default function AskPhoto({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<VisionAnswer>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [voice, setVoice] = useState<VoiceStatus>();
  const inFlight = useRef(false);
  const stopVoice = useRef<() => void>(undefined);

  function stopListening() {
    stopVoice.current?.();
    stopVoice.current = undefined;
    setVoice(undefined);
  }

  useEffect(() => {
    const camera = video.current;
    const onHidden = () => { if (document.hidden) stopListening(); };
    camera?.addEventListener("emptied", stopListening);
    camera?.addEventListener("pause", stopListening);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      stopVoice.current?.();
      stopVoice.current = undefined;
      camera?.removeEventListener("emptied", stopListening);
      camera?.removeEventListener("pause", stopListening);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [video]);

  async function submitQuestion(text: string, draw = false) {
    const questionText = text.trim().slice(0, MAX_VISION_QUESTION);
    if (!questionText || inFlight.current) return;
    setError("");
    setAnswer(undefined);
    let body: { question: string; photo?: string; mode?: "draw" };
    try {
      body = draw ? { question: questionText, mode: "draw" } : { question: questionText, photo: capturePhoto(video.current) };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t take a photo. Try again.");
      return;
    }
    inFlight.current = true;
    setPending(true);
    try {
      const result = await api<VisionAnswer>("/api/vision/ask", { method: "POST", body });
      setAnswer(result);
      if (draw && !result.diagram) setError("Bodi couldn’t draw a diagram for that request.");
      return result.reply;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError("Give Bodi a moment, then try again.");
      else if (err instanceof ApiError && err.message !== err.code) setError(err.message);
      else setError("Couldn’t get Bodi’s answer. Try again.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    stopListening();
    void submitQuestion(question, submitter instanceof HTMLButtonElement && submitter.value === "draw");
  }

  function toggleVoice() {
    if (stopVoice.current) {
      stopListening();
      return;
    }
    if (!cameraIsReady(video.current)) return setError(cameraOff);
    setError("");
    try {
      const session = startVoice({
        onQuestion(text) {
          if (/^stop listening[.!?]*$/i.test(text)) {
            stopListening();
            return Promise.resolve(undefined);
          }
          setQuestion(text.slice(0, MAX_VISION_QUESTION));
          return submitQuestion(text);
        },
        onStatus: setVoice,
        onError(message) {
          stopListening();
          setError(message);
        },
      });
      stopVoice.current = session.stop;
      session.listen();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t start hands-free.");
    }
  }

  return (
    <section className="panel vision-ask" aria-labelledby="vision-ask-title">
      <h2 id="vision-ask-title">Ask Bodi about your work</h2>
      <p className="start-hint">Hold up your work to ask about it. Photo questions send one still to ElevenLabs. For a new diagram, describe what you want to see.</p>
      <form onSubmit={ask}>
        <label className="field">
          Your question
          <input value={question} onChange={(event) => setQuestion(event.target.value)} required
            maxLength={MAX_VISION_QUESTION} placeholder="Is my diagram right?" readOnly={pending} />
        </label>
        <div className="vision-ask-actions">
          <button className="btn-main" disabled={pending || !question.trim()}>Take photo &amp; ask</button>
          <button className="btn-quiet" value="draw" disabled={pending || !question.trim()}>Draw diagram</button>
        </div>
      </form>
      <div className="vision-voice">
        <button className="btn-quiet" type="button" onClick={toggleVoice} disabled={!voice && pending}
          aria-describedby="vision-mic-help">
          {voice ? "Stop listening" : "Start hands-free"}
        </button>
        <p id="vision-mic-help" className="start-hint" role="status">
          {voice ? voiceLabels[voice] : "Say your question aloud. Your browser may use an online speech service."}
        </p>
      </div>
      <div className="vision-ask-reply" role="status">{pending ? "Bodi is working on your question…" : answer?.reply}</div>
      {answer?.diagram && <Diagram diagram={answer.diagram} />}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
