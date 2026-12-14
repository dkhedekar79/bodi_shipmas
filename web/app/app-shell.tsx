"use client";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { type Me } from "./app-client";
import "./app.css";

export function AppShell({ me, active, children, wide }: { me: Me | null; active?: "dashboard" | "lockin" | "account"; children: ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const router = useRouter();
  // Settings sits in the closed menu, so its link never scrolls into view to prefetch itself.
  useEffect(() => { router.prefetch("/account"); }, [router]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("mousedown", close); addEventListener("keydown", close);
    return () => { removeEventListener("mousedown", close); removeEventListener("keydown", close); };
  }, [open]);
  const initials = me?.name ? me.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase() : "";
  return (
    <div className="app">
      <header className="app-bar">
        <div className={`app-width app-bar-inner${wide ? " is-wide" : ""}`}>
          <Link className="app-brand" href="/dashboard" aria-label="Bodi dashboard">
            <Image src="/bodi/brand/brand-mark-small-256.webp" width={30} height={30} alt="" />
            <span>bodi<i>.</i></span>
          </Link>
          <nav className="app-nav" aria-label="App">
            <Link href="/dashboard" aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</Link>
            <Link href="/lockin" aria-current={active === "lockin" ? "page" : undefined}>Lock in</Link>
          </nav>
          <div className="app-account" ref={menu}>
            <button type="button" className="app-avatar" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label="Menu">
              {initials || <Image className="app-avatar-blank" src="/bodi/mood/mood-watch-256.webp" width={40} height={40} alt="" />}
            </button>
            {open && (
              <div className="app-menu" role="menu">
                {me && <div className="app-menu-who"><strong>{me.name || "Your Bodi"}</strong><span>Saved in this browser</span></div>}
                <Link role="menuitem" href="/account" onClick={() => setOpen(false)}>Settings & devices</Link>
                <Link role="menuitem" href="/onboarding" onClick={() => setOpen(false)}>Setup checklist</Link>
                <Link role="menuitem" href="/terms" onClick={() => setOpen(false)}>Terms</Link>
                <Link role="menuitem" href="/privacy" onClick={() => setOpen(false)}>Privacy</Link>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className={`app-width app-main${wide ? " is-wide" : ""}`}>{children}</main>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <div className="app-loading" role="status"><i aria-hidden="true" /><span>{label}…</span></div>;
}

/** The page's layout in grey while its first data loads, so the frame appears at once instead of a spinner. */
export function PageSkeleton({ kind, label }: { kind: "dashboard" | "lockin" | "account"; label: string }) {
  const block = (height: CSSProperties["height"], extra: CSSProperties = {}) => <i className="skel-block" style={{ height, ...extra }} />;
  const head = (
    <div className="dash-head"><div className="skel-head">{block(40, { width: "min(420px, 80vw)" })}{block(16, { width: 220 })}</div></div>
  );
  return (
    <div className="skel" role="status" aria-busy="true">
      <span className="sr-only">{label}…</span>
      {kind === "dashboard" ? (
        <>
          {head}
          <div className="dash-grid">
            <div className="dash-col">{block(250, { borderRadius: 22 })}<div className="stats">{[0, 1, 2, 3].map((i) => <i key={i} className="skel-block" style={{ height: 92, borderRadius: 16 }} />)}</div>{block(280)}</div>
            <div className="dash-col">{block(230)}{block(170)}</div>
          </div>
        </>
      ) : kind === "lockin" ? (
        <div className="lock">
          <div className="lock-main">{block(430, { borderRadius: 24 })}{block(140)}</div>
          <div className="lock-side">{block("min(640px, calc(100vh - 120px))")}</div>
        </div>
      ) : (
        <>{head}<div className="dash-col">{block(170)}{block(260)}{block(140)}</div></>
      )}
    </div>
  );
}

export function DeviceChips({ conns }: { conns: { extensionConnected: boolean; extensionPaired: boolean; visionEnabled: boolean; visionCalibrated?: boolean; phoneVerified: boolean } | null }) {
  if (!conns) return null;
  const chrome = conns.extensionPaired && conns.extensionConnected;
  return (
    <ul className="chips" aria-label="Devices">
      <li data-on={chrome}>{chrome ? "Chrome connected" : conns.extensionPaired ? "Chrome offline" : "Chrome not set up"}</li>
      <li data-on={conns.visionEnabled}>{conns.visionEnabled ? "Vision on" : conns.visionCalibrated ? "Vision off" : "Vision not calibrated"}</li>
      <li data-on={conns.phoneVerified}>{conns.phoneVerified ? "Phone connected" : "No phone"}</li>
    </ul>
  );
}
