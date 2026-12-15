"use client";
import Scenery from "./scenery";
import { Brand } from "./brand";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Me } from "./app-client";
import BodiPet from "./bodi-pet";
import "./app.css";

const pages = [
  ["dashboard", "Home"], ["planner", "Planner"], ["lockin", "Focus"], ["progress", "Progress"],
  ["challenges", "Group Challenges"], ["account", "Settings"],
] as const;

export function AppShell({ me, active, children, wide }: { me: Me | null; active?: typeof pages[number][0]; children: ReactNode; wide?: boolean }) {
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
  const initials = me?.name ? me.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase() : "";
  return (
    <div className="app" data-view={active}>
      <Scenery view={active} />
      <header className="app-bar">
        <div className={`app-width app-bar-inner${wide ? " is-wide" : ""}`}>
          <Link className="app-brand" href="/dashboard" aria-label="Bodi dashboard">
            <Brand />
          </Link>
          <nav className="app-nav" aria-label="App">
            {pages.map(([id, title]) => (
              <Link key={id} href={`/${id}`} aria-current={active === id ? "page" : undefined}>
                {id === "challenges" ? <><span className="app-nav-full">{title}</span><span className="app-nav-short">Groups</span></> : title}
              </Link>
            ))}
          </nav>
          <div className="app-account" ref={menu}>
            <button type="button" className="app-avatar" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label="Menu">
              {initials || <Image className="app-avatar-blank" src="/bodi/mood/mood-watch-256.webp" width={40} height={40} alt="" />}
            </button>
            {open && (
              <div className="app-menu" role="menu">
                {me && <div className="app-menu-who"><strong>{me.name || "Your Bodi"}</strong><span>Saved in this browser</span></div>}
                <Link role="menuitem" href="/account" onClick={() => setOpen(false)}>Settings</Link>
                <a role="menuitem" href="/vision">Bodi Vision</a>
                <Link role="menuitem" href="/onboarding" onClick={() => setOpen(false)}>Setup checklist</Link>
                <Link role="menuitem" href="/">Watch the film</Link>
                <Link role="menuitem" href="/terms" onClick={() => setOpen(false)}>Terms</Link>
                <Link role="menuitem" href="/privacy" onClick={() => setOpen(false)}>Privacy</Link>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className={`app-width app-main${wide ? " is-wide" : ""}`}>{children}</main>
      {me?.onboarded && <BodiPet />}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return <div className="app-loading" role="status"><i aria-hidden="true" /><span>{label}…</span></div>;
}

export function PageSkeleton({ label }: { kind: string; label: string }) {
  return <Spinner label={label} />;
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
