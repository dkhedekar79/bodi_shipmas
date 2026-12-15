"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const subscribeToPlatform = () => () => {};
const onMac = () => /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
const serverMac = () => false;
export const useMacPet = () => useSyncExternalStore(subscribeToPlatform, onMac, serverMac);

let petRequested = false;
const subscribers = new Set<() => void>();
function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
const getPetRequested = () => {
  try { return sessionStorage.getItem("bodi.pet.open") === "true"; }
  catch { return petRequested; }
};

export default function PetLauncher({ className, children }: { className?: string; children?: ReactNode }) {
  const showing = useSyncExternalStore(subscribe, getPetRequested, () => false);
  return <button type="button" className={className} aria-pressed={showing} onClick={() => {
    window.location.href = showing ? "bodipet://hide" : "bodipet://show";
    petRequested = !showing;
    try { sessionStorage.setItem("bodi.pet.open", String(petRequested)); } catch { /* Use in-memory state if storage is unavailable. */ }
    for (const listener of subscribers) listener();
  }}>
    {children}{showing ? "Put Bodi away" : "Ask Bodi"}
  </button>;
}
