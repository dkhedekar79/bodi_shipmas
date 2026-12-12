"use client";
// There is one Focus Studio: the Chrome extension's. When the extension is installed its
// content script marks <html data-bodi-extension> on Bodi pages and listens for this message.
import { type MouseEvent, type ReactNode, type Ref, useEffect } from "react";

export function extensionInstalled() {
  return typeof document !== "undefined" && !!document.documentElement.dataset.bodiExtension;
}

export function openStudio() {
  window.postMessage({ source: "bodi-site", type: "open_studio" }, window.location.origin);
}

export default function OpenStudio({ className, children, ref }: { className?: string; children: ReactNode; ref?: Ref<HTMLAnchorElement> }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!extensionInstalled()) return; // falls through to /setup
    e.preventDefault();
    openStudio();
  };
  return <a ref={ref} className={className} href="/setup" onClick={onClick}>{children}</a>;
}

/** On /focus: open the extension's studio straight away when it's installed. */
export function AutoOpenStudio() {
  useEffect(() => {
    const t = setTimeout(() => { if (extensionInstalled()) openStudio(); }, 300);
    return () => clearTimeout(t);
  }, []);
  return null;
}
