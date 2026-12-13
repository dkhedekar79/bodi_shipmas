"use client";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { logOut, type Me } from "./app-client";
import "./app.css";

export function AppShell({ me, active, children, wide }: { me: Me | null; active?: "dashboard" | "lockin" | "account"; children: ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    addEventListener("mousedown", close); addEventListener("keydown", close);
    return () => { removeEventListener("mousedown", close); removeEventListener("keydown", close); };
  }, [open]);
  const initials = me?.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase() ?? "";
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
            <button type="button" className="app-avatar" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label="Account menu">
              {initials || <span className="app-avatar-blank" />}
            </button>
            {open && (
              <div className="app-menu" role="menu">
                {me && <div className="app-menu-who"><strong>{me.name}</strong><span>{me.email}</span></div>}
                <Link role="menuitem" href="/account" onClick={() => setOpen(false)}>Account & devices</Link>
                <Link role="menuitem" href="/onboarding" onClick={() => setOpen(false)}>Setup checklist</Link>
                <Link role="menuitem" href="/terms" onClick={() => setOpen(false)}>Terms</Link>
                <Link role="menuitem" href="/privacy" onClick={() => setOpen(false)}>Privacy</Link>
                <button role="menuitem" type="button" onClick={() => void logOut()}>Log out</button>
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
