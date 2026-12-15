interface SpeechInput extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(track: MediaStreamTrack): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechInput;
  webkitSpeechRecognition?: new () => SpeechInput;
};

export type VoiceStatus = "starting" | "listening" | "answering" | "speaking";

const speechErrors: Record<string, string> = {
  "not-allowed": "Allow microphone access in your browser, then start hands-free again.",
  "service-not-allowed": "This browser blocked speech recognition. Try Chrome or type your question.",
  "audio-capture": "Bodi couldn’t access a microphone. Check your microphone and try again.",
  "network": "Speech recognition couldn’t connect. Try again or type your question.",
};

export function startVoice({
  onQuestion, onStatus, onError,
}: {
  onQuestion: (text: string) => Promise<string | undefined>;
  onStatus: (status: VoiceStatus) => void;
  onError: (message: string) => void;
}) {
  const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow;
  const Recognition = SpeechRecognition ?? webkitSpeechRecognition;
  if (!Recognition) throw new Error("Hands-free questions need a browser with speech recognition, such as Chrome.");

  const recognition = new Recognition();
  recognition.lang = navigator.language || "en-GB";
  // One speech turn at a time. Restart only after the answer has finished playing.
  recognition.continuous = false;
  recognition.interimResults = false;
  let active = true;
  let starting = false;
  let recognizing = false;
  let answering = false;
  let microphone: MediaStream | undefined;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let finishSpeech: (() => void) | undefined;

  function releaseMic() {
    microphone?.getTracks().forEach(track => track.stop());
    microphone = undefined;
  }

  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(restart);
    if (recognizing) recognition.abort();
    releaseMic();
    if (finishSpeech) {
      finishSpeech();
      window.speechSynthesis.cancel();
    }
  }

  function fail(message: string) {
    stop();
    onError(message);
  }

  async function listen() {
    if (!active || starting || recognizing || answering) return;
    starting = true;
    try {
      onStatus("starting");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      microphone = stream;
      recognition.start(stream.getAudioTracks()[0]);
      recognizing = true;
    } catch (error) {
      if (active) {
        const permissionDenied = error instanceof DOMException && error.name === "NotAllowedError";
        fail(permissionDenied ? speechErrors["not-allowed"] : "Couldn’t start listening. Check your microphone and try again.");
      }
    } finally {
      starting = false;
    }
  }

  function speak(text: string) {
    if (typeof SpeechSynthesisUtterance === "undefined" || !window.speechSynthesis) return;
    onStatus("speaking");
    return new Promise<void>((resolve) => {
      const message = new SpeechSynthesisUtterance(text);
      message.lang = recognition.lang;
      const timeout = setTimeout(() => {
        window.speechSynthesis.cancel();
        finish();
      }, 50_000);
      function finish() {
        clearTimeout(timeout);
        finishSpeech = undefined;
        resolve();
      }
      finishSpeech = finish;
      message.onend = message.onerror = finish;
      try {
        window.speechSynthesis.speak(message);
      } catch {
        finish();
      }
    });
  }

  recognition.addEventListener("audiostart", () => {
    if (active && !answering) onStatus("listening");
  });
  recognition.addEventListener("end", () => {
    recognizing = false;
    releaseMic();
    if (active && !answering) restart = setTimeout(listen, 350);
  });
  recognition.addEventListener("error", (event) => {
    if (!active) return;
    const { error } = event as Event & { error: string };
    if (error === "no-speech" || (error === "aborted" && answering)) return;
    fail(speechErrors[error] ?? "The microphone stopped listening. Start hands-free again.");
  });
  recognition.addEventListener("result", async (event) => {
    if (!active || answering) return;
    const { results, resultIndex } = event as Event & {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
    };
    const result = results[resultIndex];
    const text = result?.isFinal ? result[0].transcript.trim() : "";
    if (!text) return;

    answering = true;
    onStatus("answering");
    if (recognizing) recognition.abort();
    releaseMic();
    try {
      const reply = await onQuestion(text);
      if (active && reply) await speak(reply);
    } finally {
      answering = false;
      // If recognition is still closing, its end event starts the next turn.
      void listen();
    }
  });

  return { listen, stop };
}
