"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "./lib-client";
import "./app.css";

function score(pw: string) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return pw ? Math.max(1, s) : 0;
}

function safeNext(): string | null {
  if (typeof location === "undefined") return null;
  const n = new URLSearchParams(location.search).get("next");
  return n && n.startsWith("/") && !n.startsWith("//") ? n : null;
}

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (signup && !agree) return setError("Please agree to the Terms and Privacy Policy to continue.");
    setBusy(true);
    try {
      const r = await api<{ user: { onboarded: boolean } }>(signup ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST", body: signup ? { name, email, password, acceptTerms: agree } : { email, password },
      });
      location.assign(signup || !r.user.onboarded ? "/onboarding" : safeNext() || "/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? (err.status === 429 ? "Too many attempts. Wait a few minutes and try again." : err.message) : "Couldn't reach Bodi. Check your connection.");
      setBusy(false);
    }
  };
  const s = score(password);

  return (
    <div className="auth">
      <aside className="auth-art">
        <Link className="app-brand" href="/" aria-label="Bodi home">
          <Image src="/bodi/brand/brand-mark-small-256.webp" width={30} height={30} alt="" />
          <span>bodi<i>.</i></span>
        </Link>
        <div>
          <h2>{signup ? <>Lock in, <em>together.</em></> : <>Welcome <em>back.</em></>}</h2>
          <p>{signup ? "Bodi sets up your laptop for the task, notices when you drift, and keeps every session you finish." : "Your sessions, streak and setup are right where you left them."}</p>
          <ul className="auth-points">
            <li>A dashboard of every study session</li>
            <li>One tab to focus and ask Bodi for help</li>
            <li>Vision runs on your laptop; video never leaves it</li>
          </ul>
        </div>
        <Image className="auth-bodi" src={signup ? "/bodi/mood/mood-encourage.webp" : "/bodi/mood/mood-proud.webp"} width={600} height={600} alt="" priority />
      </aside>
      <section className="auth-side">
        <div className="auth-card">
          <h1>{signup ? "Create your account" : "Log in"}</h1>
          <p>{signup ? "It takes a minute. Then we'll connect Chrome, Vision and your phone." : "Pick up where you left off."}</p>
          <form onSubmit={submit} noValidate>
            {signup && (
              <div className="field">
                <label htmlFor="name">Your name</label>
                <input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="pw-wrap">
                <input id="password" type={show ? "text" : "password"} autoComplete={signup ? "new-password" : "current-password"} value={password}
                  onChange={(e) => setPassword(e.target.value)} minLength={signup ? 8 : undefined} maxLength={200} required style={{ paddingRight: 64 }} />
                <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}>{show ? "Hide" : "Show"}</button>
              </div>
              {signup && <>
                <div className="pw-meter" data-score={s} aria-hidden="true"><i /><i /><i /><i /></div>
                <small>At least 8 characters. Longer is stronger.</small>
              </>}
            </div>
            {signup && (
              <label className="agree">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>I agree to Bodi’s <Link href="/terms" target="_blank">Terms of Service</Link> and <Link href="/privacy" target="_blank">Privacy Policy</Link>, and I’m 13 or older (or have a parent or guardian’s permission).</span>
              </label>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn-main" disabled={busy || !email || !password || (signup && (!name || !agree))}>
              {busy ? <><span className="spin" aria-hidden="true" /> {signup ? "Creating account" : "Logging in"}</> : signup ? "Create account" : "Log in"}
            </button>
          </form>
          <p className="auth-switch">
            {signup ? <>Already have an account? <Link href="/login">Log in</Link></> : <>New to Bodi? <Link href="/signup">Create an account</Link></>}
          </p>
        </div>
      </section>
    </div>
  );
}
