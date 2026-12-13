import { describe, expect, it } from "vitest";
import { MIN_EXTENSION_VERSION, isExtensionOutdated } from "../lib/extension-version";

describe("isExtensionOutdated", () => {
  it("flags versions before the site bridge could pair", () => {
    expect(isExtensionOutdated("0.6.6")).toBe(true);
    expect(isExtensionOutdated("0.6.9")).toBe(true);
    expect(isExtensionOutdated("0.5")).toBe(true);
  });

  it("accepts the minimum and anything newer", () => {
    expect(isExtensionOutdated(MIN_EXTENSION_VERSION)).toBe(false);
    expect(isExtensionOutdated("0.7.1")).toBe(false);
    expect(isExtensionOutdated("0.10.0")).toBe(false);
    expect(isExtensionOutdated("1.0")).toBe(false);
  });

  it("does not block on versions it cannot read", () => {
    expect(isExtensionOutdated("dev")).toBe(false);
    expect(isExtensionOutdated("")).toBe(false);
  });
});
