import { stripVoiceTags } from "./interactive-providers";
import type { VisionAnswer, VisionDiagram } from "./vision-photo";

function diagramFrom(value: unknown): VisionDiagram | undefined {
  if (!value || typeof value !== "object") return;
  const { title, nodes, arrows } = value as Record<string, unknown>;
  if (typeof title !== "string" || !title.trim() || !Array.isArray(nodes) || !Array.isArray(arrows)) return;

  const cleanNodes = new Map<number, string>();
  for (const node of nodes.slice(0, 9)) {
    if (!node || typeof node !== "object") continue;
    const { slot, label } = node as Record<string, unknown>;
    if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 || slot > 8 ||
        typeof label !== "string" || !label.trim()) continue;
    cleanNodes.set(slot, label.trim().slice(0, 44));
  }
  if (!cleanNodes.size) return;

  const cleanArrows: VisionDiagram["arrows"] = [];
  for (const arrow of arrows.slice(0, 12)) {
    if (!Array.isArray(arrow) || arrow.length !== 2) continue;
    const [from, to] = arrow;
    if (from === to || !cleanNodes.has(from) || !cleanNodes.has(to) ||
        cleanArrows.some(([start, end]) => start === from && end === to)) continue;
    cleanArrows.push([from, to]);
  }
  return {
    title: title.trim().slice(0, 100),
    nodes: Array.from(cleanNodes, ([slot, label]) => ({ slot, label })),
    arrows: cleanArrows,
  };
}

export function parseVisionAnswer(raw: string): VisionAnswer {
  const output = raw.trim()
    .replace(/^(?:\[[a-z][a-z' -]{1,24}\]\s*)+/i, "")
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  let reply = output;
  let diagram: VisionDiagram | undefined;
  if (output.startsWith("{")) {
    try {
      const answer = JSON.parse(output);
      reply = typeof answer.reply === "string" ? answer.reply : "";
      diagram = diagramFrom(answer.diagram);
    } catch {
      return { reply: "" };
    }
  }
  return { reply: stripVoiceTags(reply).slice(0, 2000), ...(diagram && { diagram }) };
}
