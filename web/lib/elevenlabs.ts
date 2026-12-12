import "server-only";

const AGENT_HOST = "api.elevenlabs.io";
const CONVERSATION_PATH = "/v1/convai/conversation";

export function getElevenLabsConfig() {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  const agentId = process.env.ELEVENLABS_AGENT_ID?.trim();
  return apiKey && agentId && /^[a-z\d_-]{8,128}$/i.test(agentId) ? { apiKey, agentId } : null;
}

type ElevenLabsConfig = NonNullable<ReturnType<typeof getElevenLabsConfig>>;

/** A private, text-only conversation carries one request and returns one final reply. */
export async function elevenLabsReply(config: ElevenLabsConfig, instructions: string, input: unknown, timeoutMs = 10_000) {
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
        if (event?.type === "conversation_initiation_metadata" && !sent) {
          sent = true;
          socket.send(JSON.stringify({ type: "user_message", text: JSON.stringify(input) }));
        } else if (event?.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", event_id: event.ping_event?.event_id }));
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
