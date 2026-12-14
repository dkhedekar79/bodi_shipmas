"use client";
// Links for the public site that know whether this browser already has a Bodi workspace. The
// readable bodi_signed_in cookie only says "probably": app pages check for real and send a
// browser without one to /onboarding, where starting needs no sign-up.
import Link from "next/link";
import { useSyncExternalStore } from "react";

function Arrow({ direction = "up" }: { direction?: "up" | "right" }) {
  return <span className={`arrow-icon arrow-${direction}`} aria-hidden="true" />;
}

const noSubscribe = () => () => {};
export function useSignedIn(): boolean | null {
  return useSyncExternalStore(noSubscribe, () => /(?:^|;\s*)bodi_signed_in=1(?:;|$)/.test(document.cookie), () => null);
}

/** Header: "Open dashboard" for a returning browser, otherwise "Get started". */
export function HeaderAuth() {
  const signedIn = useSignedIn();
  if (signedIn) return <Link className="site-button header-action" href="/dashboard">Open dashboard <Arrow direction="right" /></Link>;
  return <Link className="site-button header-action header-start" href="/onboarding">Get started <Arrow /></Link>;
}

/** Film HUD and end-of-film links. */
export function FilmLinks({ place }: { place: "hud" | "end" }) {
  const signedIn = useSignedIn();
  if (place === "hud") {
    return signedIn
      ? <Link className="reel-open" href="/dashboard">Dashboard <Arrow direction="right" /></Link>
      : <Link className="reel-open" href="/onboarding">Get started <Arrow /></Link>;
  }
  return signedIn
    ? <Link className="reel-primary" href="/dashboard">Open your dashboard <Arrow direction="right" /></Link>
    : <Link className="reel-primary" href="/onboarding">Get started free <Arrow /></Link>;
}
