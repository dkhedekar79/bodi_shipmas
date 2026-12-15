import "server-only";

const AGENT_HOST = "api.elevenlabs.io";
const CONVERSATION_PATH = "/v1/convai/conversation";

export function getElevenLabsConfig() {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  const agentId = process.env.ELEVENLABS_AGENT_ID?.trim();
  return apiKey && agentId && /^[a-z\d_-]{8,128}$/i.test(agentId) ? { apiKey, agentId } : null;
}

type ElevenLabsConfig = NonNullable<ReturnType<typeof getElevenLabsConfig>>;

export interface ElevenLabsImage { mime: string; data: string }

/** Upload an image into a live conversation; ElevenLabs returns the id a multimodal message refers to. */
async function uploadImage(config: ElevenLabsConfig, conversationId: string, image: ElevenLabsImage, signal: AbortSignal) {
  if (!/^[\w-]{1,128}$/.test(conversationId)) throw new Error("invalid conversation id");
  const form = new FormData();
  const ext = image.mime === "image/png" ? "png" : "jpg";
  form.append("file", new Blob([Buffer.from(image.data, "base64")], { type: image.mime }), `screenshot.${ext}`);
  const res = await fetch(`https://${AGENT_HOST}/v1/convai/conversations/${conversationId}/files`, {
    method: "POST", headers: { "xi-api-key": config.apiKey }, body: form, cache: "no-store", redirect: "error", signal,
  });
  if (!res.ok) throw new Error(`file upload HTTP ${res.status}${res.status === 400 || res.status === 422 ? " (is File Input enabled on the agent?)" : ""}`);
  const body: { file_id?: unknown } | null = await res.json().catch(() => null);
  if (typeof body?.file_id !== "string" || !body.file_id) throw new Error("file upload returned no file_id");
  return body.file_id;
}

/**
 * A private, text-only conversation carries one request and returns one final reply.
 * With images (screenshots), they are uploaded into the conversation and sent with the request as a
 * multimodal message; the agent needs File Input enabled and a vision-capable model. If the upload
 * fails, the request can go as text unless the caller requires the image.
 */
export async function elevenLabsReply(config: ElevenLabsConfig, instructions: string, input: unknown, timeoutMs = 10_000, images: ElevenLabsImage[] = [], { requireImage = false } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  const endpoint = new URL(`https://${AGENT_HOST}${CONVERSATION_PATH}/get-signed-url`);
  endpoint.searchParams.set("agent_id", config.agentId);
  const response = await fetch(endpoint, {
    headers: { "xi-api-key": config.apiKey },
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    // 401/403 usually means the key lacks the Agents (convai) permission; 404 means a wrong agent ID.
    throw new Error(`signed-url HTTP ${response.status}${response.status === 401 || response.status === 403 ? " (key needs Agents access)" : response.status === 404 ? " (agent not found)" : ""}`);
  }

  const data: { signed_url?: unknown } | null = await response.json();
  const url = typeof data?.signed_url === "string" ? URL.parse(data.signed_url) : null;
  if (!url || url.protocol !== "wss:" || url.host !== AGENT_HOST || url.pathname !== CONVERSATION_PATH || url.username || url.password) {
    throw new Error("ElevenLabs returned an invalid conversation URL");
  }
  signal.throwIfAborted();

  return new Promise<string>((resolve, reject) => {
    const socket = new WebSocket(url);
    let started = false;
    let sent = false;
    let settled = false;

    function finish(result: Error | string) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      socket.close();
      if (typeof result === "string") resolve(result);
      else reject(result);
    }

    function abort() {
      finish(new Error(`timed out after ${timeoutMs}ms${sent ? " waiting for the reply" : " connecting"}`));
    }

    signal.addEventListener("abort", abort, { once: true });
    socket.addEventListener("open", () => {
      if (settled) return;
      socket.send(JSON.stringify({
        type: "conversation_initiation_client_data",
        dynamic_variables: { bodi_instructions: instructions },
      }));
    });
    // The close event that follows an error carries the code and reason, so let it report the failure.
    socket.addEventListener("error", () => setTimeout(() => finish(new Error("websocket error")), 1500));
    socket.addEventListener("close", (e) => finish(new Error(`closed before replying (${e.code}${e.reason ? ` ${e.reason}` : ""})`)));
    socket.addEventListener("message", ({ data }) => {
      if (settled || typeof data !== "string") return;
      try {
        const event = JSON.parse(data);
        if (event?.type === "conversation_initiation_metadata" && !started) {
          started = true;
          const conversationId = String(event.conversation_initiation_metadata_event?.conversation_id ?? "");
          if (!images.length) {
            socket.send(JSON.stringify({ type: "user_message", text: JSON.stringify(input) }));
            sent = true;
            return;
          }
          Promise.all(images.map((image) => uploadImage(config, conversationId, image, signal)))
            .then((fileIds) => {
              if (settled) return;
              socket.send(JSON.stringify({
                type: "multimodal_message",
                text: { type: "user_message", text: JSON.stringify(input) },
                files: fileIds.map((file_id) => ({ type: "file_input", file_id })),
              }));
              sent = true;
            })
            .catch((error: Error) => {
              if (settled) return;
              if (requireImage) return finish(error);
              const note = `The screenshot could not be shown (${error.message.slice(0, 120)}). Use inspect_page or get_page_text instead.`;
              socket.send(JSON.stringify({ type: "user_message", text: JSON.stringify({ ...(input as object), screenshotError: note }) }));
              sent = true;
            });
        } else if (event?.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", event_id: event.ping_event?.event_id }));
        } else if (event?.type === "client_error" && requireImage) {
          finish(new Error("ElevenLabs rejected the photo question"));
        } else if (event?.type === "agent_response" && sent) {
          const reply = event.agent_response_event?.agent_response;
          if (typeof reply === "string" && reply.trim()) finish(reply);
        }
      } catch {
        finish(new Error("ElevenLabs conversation returned an invalid message"));
      }
    });
  });
}
