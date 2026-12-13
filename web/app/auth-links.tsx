"use client";
// Signed-in aware links for the public site. The readable bodi_signed_in cookie only says
// "probably signed in": the app pages check the real login and send stale ones to /login.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

function Arrow({ direction = "up" }: { direction?: "up" | "right" }) {
  return <span className={`arrow-icon arrow-${direction}`} aria-hidden="true" />;
}

const noSubscribe = () => () => {};
export function useSignedIn(): boolean | null {
  return useSyncExternalStore(noSubscribe, () => /(?:^|;\s*)bodi_signed_in=1(?:;|$)/.test(document.cookie), () => null);
}

/** Header: "Open dashboard" when signed in, otherwise "Log in" + "Get started". */
export function HeaderAuth() {
  const signedIn = useSignedIn();
  if (signedIn) return <Link className="site-button header-action" href="/dashboard">Open dashboard <Arrow direction="right" /></Link>;
  return (
    <div className="header-auth">
      <Link className="header-login" href="/login">Log in</Link>
      <Link className="site-button header-start" href="/signup">Get started</Link>
    </div>
  );
}

/** Film HUD and end-of-film links. */
export function FilmLinks({ place }: { place: "hud" | "end" }) {
  const signedIn = useSignedIn();
  if (place === "hud") {
    return signedIn
      ? <Link className="reel-open" href="/dashboard">Dashboard <Arrow direction="right" /></Link>
      : <><Link className="reel-setup-link" href="/login">Log in</Link><Link className="reel-open" href="/signup">Get started <Arrow /></Link></>;
  }
  return signedIn
    ? <Link className="reel-primary" href="/dashboard">Open your dashboard <Arrow direction="right" /></Link>
    : <><Link className="reel-primary" href="/signup">Get started free <Arrow /></Link><Link href="/login">I have an account</Link></>;
}

/**
 * After the film: signed-in visitors who keep scrolling glide straight into their dashboard;
 * everyone else gets a clear way in.
 */
export function HomeEntry() {
  const signedIn = useSignedIn();
  const ref = useRef<HTMLElement>(null);
  const [going, setGoing] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const el = ref.current;
    if (!el || !signedIn) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio > 0.55) { setGoing(true); io.disconnect(); setTimeout(() => router.push("/dashboard"), 650); }
    }, { threshold: [0.55, 0.8] });
    io.observe(el);
    return () => io.disconnect();
  }, [signedIn, router]);
  return (
    <section ref={ref} className="home-entry" aria-labelledby="entry-title" data-going={going || undefined}>
      <div className="home-entry-card">
        <Image src={signedIn ? "/bodi/mood/mood-encourage-256.webp" : "/bodi/mood/mood-focus-256.webp"} width={140} height={140} alt="" />
        {signedIn ? (
          <>
            <h2 id="entry-title">{going ? "Taking you to your dashboard…" : "Welcome back."}</h2>
            <p>Your sessions, streak and next lock-in are waiting.</p>
            <Link className="site-button" href="/dashboard">Open dashboard <Arrow direction="right" /></Link>
          </>
        ) : (
          <>
            <h2 id="entry-title">Ready to lock in?</h2>
            <p>Make a free account. Setup walks you through Chrome, Vision and your phone in about five minutes, then you’re straight into your first session.</p>
            <div className="home-entry-links">
              <Link className="site-button" href="/signup">Get started free <Arrow /></Link>
              <Link className="site-button button-quiet" href="/login">Log in</Link>
            </div>
            <small>By signing up you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.</small>
          </>
        )}
      </div>
    </section>
  );
}
