import { useSyncExternalStore } from "react";

export type Plan = { id: string; task: string; minutes: number; done: boolean };
export const planKey = (owner: string) => "bodi.plans." + owner;
function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("plans-changed", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("plans-changed", update);
  };
}

export function usePlans(owner: string) {
  const key = planKey(owner);
  const raw = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(key); } catch { return null; }
  }, () => null);
  let plans: Plan[] = [];
  try {
    const items = JSON.parse(raw || "[]");
    plans = items.filter((p: Plan) => typeof p.task === "string" && typeof p.id === "string" && Number.isInteger(p.minutes) && p.minutes > 0 && p.minutes <= 90);
  } catch { /* Missing or unreadable browser storage. */ }
  function save(next: Plan[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event("plans-changed"));
      return true;
    } catch { return false; }
  }
  return { plans, save };
}
