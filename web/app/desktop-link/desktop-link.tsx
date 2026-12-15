"use client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "../lib-client";

export default function DesktopLink() {
  const [challenge, setChallenge] = useState("");
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (!/^[a-f0-9]{64}$/.test(value)) return;
    queueMicrotask(() => setChallenge(value));
    void api<{ user: { name: string } }>("/api/me").then(({ user }) => {
      setWorkspace(user.name);
      setSignedIn(true);
    }).catch((e) => {
      if (e instanceof ApiError && e.status === 401) setSignedIn(false);
      else setError("Couldn’t load your workspace. Open the link again from Bodi Pet.");
    });
  }, []);

  async function connect() {
    setBusy(true);
    setError("");
    try {
      await api("/api/desktop/link", { method: "POST", body: { challenge } });
      history.replaceState(null, "", location.pathname);
      setLinked(true);
    } catch {
      setError("Couldn’t link this pet. Start a new link from Bodi Pet.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-lg place-items-center px-5 py-12">
      <section className="card w-full p-7" aria-labelledby="link-title">
        <Image src="/bodi/mood/mood-watch-256.webp" width={76} height={76} alt="" />
        <h1 id="link-title" className="mt-3 text-3xl">{linked ? "Desktop pet linked" : "Link your desktop pet"}</h1>
        {linked ? (
          <><p className="mt-3">Lock-ins started from Bodi Pet now show on this dashboard.</p>
            <Link className="btn-primary mt-5" href="/dashboard">Go to dashboard</Link></>
        ) : challenge ? (
          <>
            <p className="mt-3">Only continue if this code matches the one shown in Bodi Pet.</p>
            <p className="my-4 font-mono text-xl font-semibold tracking-widest">{challenge.slice(0, 4).toUpperCase()}-{challenge.slice(4, 8).toUpperCase()}</p>
            {signedIn === false ? <p>Copy this page’s address and open it in the browser profile where you use your Bodi dashboard.</p> : (
              <button className="btn-primary" type="button" disabled={busy || signedIn !== true} onClick={() => void connect()}>
                {busy ? "Linking…" : workspace ? `Connect to ${workspace}’s workspace` : "Connect to this workspace"}
              </button>
            )}
          </>
        ) : <p className="mt-3">Choose Connect dashboard in Bodi Pet to get a fresh link.</p>}
        {error && <p className="mt-3" role="alert">{error}</p>}
      </section>
    </main>
  );
}
