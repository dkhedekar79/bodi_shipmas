// Oldest extension whose site bridge answers "pair" and "open_vision". Earlier builds (0.6.x)
// only handle "open_studio" and ignore everything else, so the site would wait and time out.
export const MIN_EXTENSION_VERSION = "0.7.0";

function parts(version: string): number[] | null {
  if (!/^\d+(\.\d+)*$/.test(version)) return null;
  return version.split(".").map(Number);
}

/** True when the installed extension is too old for onboarding. Unreadable versions are allowed. */
export function isExtensionOutdated(version: string, min: string = MIN_EXTENSION_VERSION): boolean {
  const have = parts(version), need = parts(min);
  if (!have || !need) return false;
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const a = have[i] ?? 0, b = need[i] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
}
