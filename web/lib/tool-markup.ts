// Some models (seen with the ElevenLabs agent) answer with XML-style tool calls,
//   <invoke name="open_workspace"><parameter name="urls">["https://…"]</parameter></invoke>
// instead of the JSON object Bodi asks for. Rewrite that markup as {"actions":[…]} so the turn goes
// through the same validation as JSON, instead of failing and waiting on the next provider.
const INVOKE = /<invoke\s+name\s*=\s*"([^"]{1,60})"\s*>([\s\S]*?)<\/invoke>/g;
const PARAM = /<parameter\s+name\s*=\s*"([^"]{1,60})"\s*>([\s\S]*?)<\/parameter>/g;
const MAX_CALLS = 12;

function value(raw: string): unknown {
  const text = raw.trim();
  if (/^(?:[[{"]|-?\d|true$|false$|null$)/.test(text)) {
    try { return JSON.parse(text); } catch { /* plain text */ }
  }
  return text;
}

/** The markup as a JSON actions string, or null when the text has no tool calls. */
export function toolMarkupToJson(text: string): string | null {
  if (!text.includes("<invoke")) return null;
  const actions: { name: string; args: Record<string, unknown> }[] = [];
  for (const [, name, body] of text.matchAll(INVOKE)) {
    const args: Record<string, unknown> = {};
    for (const [, key, raw] of body.matchAll(PARAM)) args[key] = value(raw);
    actions.push({ name: name.trim(), args });
    if (actions.length >= MAX_CALLS) break;
  }
  return actions.length ? JSON.stringify({ actions }) : null;
}
