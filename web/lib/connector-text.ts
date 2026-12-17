import "server-only";
import { lookupConnector } from "./connector-content";
import { connectorNames, isConnector } from "./connector-types";
import { HttpError } from "./http";

export function parseConnectorText(text: string) {
  const parts = /^(find|open)\s+(?:in|from)\s+(?:google\s+)?(classroom|meet|slack|discord)\s*:\s*(.*)$/i.exec(text.trim());
  if (!parts) return null;
  const provider = parts[2].toLowerCase();
  if (!isConnector(provider)) return null;
  return { provider, open: parts[1].toLowerCase() === "open", query: parts[3].trim().slice(0, 160) };
}

export async function runConnectorText(intent: NonNullable<ReturnType<typeof parseConnectorText>>, userId?: string | null) {
  const { provider, open, query } = intent;
  const name = connectorNames[provider];
  if (!userId) return { reply: `Connect ${name} in Bodi Settings first.` } as const;
  const next = /^(next|upcoming)$/i.test(query) && (provider === "classroom" || provider === "meet");
  try {
    const result = await lookupConnector(provider, userId, next ? "" : query);
    const items = result.items;
    if (!items.length) {
      return { reply: result.limited ? `No matches in the ${name} results I could check. Try a more specific request.`
        : `I couldn’t find a match in ${name}.` } as const;
    }
    if (open) {
      const exact = items.filter(item => item.title.toLowerCase() === query.toLowerCase());
      const item = next && !result.limited ? items[0] : exact.length === 1 ? exact[0] : items.length === 1 && !result.limited ? items[0] : null;
      if (item) return { url: item.url, connectionId: result.connectionId } as const;
    }
    const titles = items.slice(0, 5).map(item => {
      const title = item.title.replace(/\s+/g, " ").slice(0, 80);
      return item.note ? `${title} (${item.note.replace(/\s+/g, " ").slice(0, 90)})` : title;
    }).join("\n");
    return { reply: `${name} matches${result.limited || items.length > 5 ? " (partial)" : ""}:\n${titles}${open ? "\nUse the exact title to open one." : ""}` } as const;
  } catch (error) {
    return { reply: error instanceof HttpError ? error.message : `I couldn’t reach ${name}. Try again in a moment.` } as const;
  }
}
