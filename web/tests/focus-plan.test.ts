import { describe, expect, it } from "vitest";
import { agentText, parsePlan, rulePlan } from "../lib/focus-plan";

describe("focus plan", () => {
  it("builds a task-specific rule plan that closes tabs first", () => {
    const p = rulePlan("History essay on the cold war", 45);
    expect(p.minutes).toBe(45);
    expect(p.steps[0].do).toBe("close my distracting tabs");
    expect(p.steps.map((s) => s.do)).toContain("open a new google doc");
    expect(p.closing).toMatch(/45-minute/);
  });

  it("follows an adjustment", () => {
    const p = rulePlan("Revise biology", 25, "don't close my tabs, make it 50 minutes and open spotify");
    expect(p.steps.some((s) => s.do === "close my distracting tabs")).toBe(false);
    expect(p.minutes).toBe(50);
    expect(p.steps.at(-1)?.do).toBe("open spotify");
  });

  it("parses model output and clamps it", () => {
    const p = parsePlan('```json\n{"intro":"Hi","steps":[{"say":"I\'ll close tabs","do":"close my distracting tabs"},{"say":"","do":"x"}],"minutes":500}\n```', 30);
    expect(p.steps).toHaveLength(1);
    expect(p.minutes).toBe(30);
    expect(() => parsePlan('{"steps":[]}', 25)).toThrow();
  });

  it("joins steps into one agent instruction", () => {
    expect(agentText({ intro: "", closing: "", minutes: 25, steps: [{ say: "a", do: "close my distracting tabs." }, { say: "b", do: "open github" }] }))
      .toBe("close my distracting tabs, then open github");
  });
});
