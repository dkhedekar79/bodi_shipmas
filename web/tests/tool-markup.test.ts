// ElevenLabs sometimes answers an agent turn with XML-style tool calls instead of the JSON we ask for.
// Reading them as the same actions avoids a failed turn and a slow fallback to the next provider.
import { describe, it, expect } from "vitest";
import { toolMarkupToJson } from "@/lib/tool-markup";
import { parseTurn } from "@/lib/interactive-agent";
import { parseTriage } from "@/lib/chat-triage";

const markup = `<function_calls>
<invoke name="open_workspace">
<parameter name="urls">["https://www.physicsandmathstutor.com/", "https://www.savemyexams.com/"]</parameter>
<parameter name="title">Chemistry</parameter>
</invoke>
<invoke name="start_focus">
<parameter name="duration">25</parameter>
</invoke>
</function_calls>`;

describe("tool-call markup", () => {
  it("becomes the JSON actions object, with JSON-looking values parsed", () => {
    expect(JSON.parse(toolMarkupToJson(markup)!)).toEqual({ actions: [
      { name: "open_workspace", args: { urls: ["https://www.physicsandmathstutor.com/", "https://www.savemyexams.com/"], title: "Chemistry" } },
      { name: "start_focus", args: { duration: 25 } },
    ] });
  });

  it("returns null for ordinary text or JSON", () => {
    expect(toolMarkupToJson("All set, your doc is open.")).toBeNull();
    expect(toolMarkupToJson('{"reply":"hi"}')).toBeNull();
  });

  it("is accepted by the agent turn parser and validated like JSON actions", () => {
    const turn = parseTurn(markup, 6, []);
    expect(turn.done).toBe(false);
    if (!turn.done) expect(turn.actions.map((a) => a.name)).toEqual(["open_workspace", "start_focus"]);
    expect(() => parseTurn('<invoke name="rm -rf"></invoke>', 6, [])).toThrow();
  });

  it("is accepted by text triage as a first Chrome turn", () => {
    const t = parseTriage('<invoke name="new_document"><parameter name="kind">doc</parameter></invoke>');
    expect(t).toMatchObject({ act: true, actions: [{ name: "new_document", args: { kind: "doc" } }] });
  });
});
