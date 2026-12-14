// Run once in the intended ElevenLabs workspace with an Agents-enabled API key.
const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
const agentName = "Bodi Chrome Agent";
const prompt = "{{bodi_instructions}}";
const agentIdPattern = /^[a-z\d_-]{8,128}$/i;

async function request(path, body, method = body ? "POST" : "GET") {
  const response = await fetch(`https://api.elevenlabs.io/v1/convai/${path}`, {
    method,
    headers: { "xi-api-key": apiKey, ...(body && { "content-type": "application/json" }) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`ElevenLabs returned HTTP ${response.status} for ${path.split("?")[0]}. Check the key's Agents permissions.`);
  return response.json();
}

async function setup() {
  if (!apiKey) throw new Error("Set ELEVENLABS_API_KEY before running setup.");

  let id = process.env.ELEVENLABS_AGENT_ID?.trim();
  if (!id) {
    const query = new URLSearchParams({ search: agentName, page_size: "100" });
    const list = await request(`agents?${query}`);
    const matches = list.agents.filter((agent) => agent.name === agentName);
    if (list.has_more || matches.length > 1) {
      throw new Error("Set ELEVENLABS_AGENT_ID to the Bodi agent you want to use, then run setup again.");
    }
    id = matches[0]?.agent_id;
  }

  if (!id) {
    const created = await request("agents/create", {
      name: agentName,
      conversation_config: {
        // File input lets Bodi show the agent screenshots; gpt-4.1-mini can read images.
        conversation: { text_only: true, max_duration_seconds: 60, client_events: ["agent_response"], file_input: { enabled: true, max_files_per_conversation: 5 } },
        agent: {
          first_message: "",
          prompt: { prompt, llm: "gpt-4.1-mini" },
          dynamic_variables: { dynamic_variable_placeholders: { bodi_instructions: "You are Bodi. Return a JSON object." } },
        },
      },
      platform_settings: {
        auth: { enable_auth: true },
        privacy: { record_voice: false, retention_days: 0 },
      },
    });
    id = created.agent_id;
  }

  if (typeof id !== "string" || !agentIdPattern.test(id)) throw new Error("ElevenLabs returned an invalid agent ID.");
  const agent = await request(`agents/${id}`);
  const config = agent.conversation_config;
  if (!agent.platform_settings?.auth?.enable_auth || !config?.conversation?.text_only ||
      !config.conversation.client_events?.includes("agent_response") || config.agent?.first_message?.trim() ||
      config.agent?.prompt?.prompt?.trim() !== prompt) {
    throw new Error("This agent's settings differ from the Bodi setup. Follow the manual setup in web/README.md, then rerun this command.");
  }

  // Agents made before screenshots existed: switch on file input so the agent can see them.
  if (!config.conversation?.file_input?.enabled) {
    await request(`agents/${id}`, { conversation_config: { conversation: { file_input: { enabled: true, max_files_per_conversation: 5 } } } }, "PATCH");
    console.log("Turned on File Input so Bodi can show the agent screenshots.");
  }
  console.log(`Agent model: ${config.agent?.prompt?.llm ?? "unknown"}. Screenshots need a model that reads images (gpt-4.1-mini does).`);

  const signed = await request(`conversation/get-signed-url?${new URLSearchParams({ agent_id: id })}`);
  if (typeof signed.signed_url !== "string" || !signed.signed_url) throw new Error("ElevenLabs did not issue a signed conversation URL.");
  console.log(`ELEVENLABS_AGENT_ID=${id}`);
}

try {
  await setup();
} catch (error) {
  console.error(error instanceof Error ? error.message : "ElevenLabs setup failed.");
  process.exitCode = 1;
}
