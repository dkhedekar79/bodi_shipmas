import { describe, it, expect } from "vitest";
import { suggest } from "@/app/suggestions";

function session(task: string, plannedMinutes: number, phone = 0, tabs = 0) {
  return { task, plannedMinutes, outcome: "completed" as const,
    distractions: { tabs, phone, drift: 0, total: phone + tabs } };
}

describe("orbit suggestions", () => {
  it("offers practical actions without inventing history", () => {
    const result = suggest("Study chemistry", []);
    expect(result.habit).toBe("");
    expect(result.minutes).toBeNull();
    expect(result.actions).toContain("Find practice questions");
  });
  it("uses completed, related timers and accounts for repeated interruptions", () => {
    const result = suggest("Draft an essay", [
      session("Debug code", 10), session("Write report", 45, 1),
      { ...session("Essay", 15, 1), outcome: "stopped" },
      { ...session("Essay", 25), outcome: "in_progress" },
    ]);
    expect(result.minutes).toBe(45);
    expect(result.tip).toContain("phone");
  });
  it("suggests quieter tabs when switching keeps interrupting work", () => {
    expect(suggest("Read notes", [session("Read", 30, 0, 1), session("Study", 30, 0, 2)]).actions)
      .toContain("Mute other tabs");
  });
});
