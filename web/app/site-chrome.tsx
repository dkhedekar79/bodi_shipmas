import Image from "next/image";
import Link from "next/link";
import OpenStudio from "./open-studio";

export function Arrow({ direction = "up" }: { direction?: "up" | "down" | "left" | "right" }) {
  return <span className={`arrow-icon arrow-${direction}`} aria-hidden="true" />;
}

export function Wordmark({ href = "/" }: { href?: string }) {
  return (
    <Link className="wordmark" href={href} aria-label="Bodi home">
      <Image src="/bodi/brand/brand-mark-small-256.webp" width={34} height={34} alt="" />
      <span>bodi<span className="wordmark-dot">.</span></span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-width header-inner">
        <Wordmark />
        <nav className="site-nav" aria-label="Main navigation">
          <Link href="/#how">How it works</Link>
          <Link href="/setup">Setup</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
        <OpenStudio className="site-button header-action">Open Focus Studio <Arrow /></OpenStudio>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-width footer-inner">
        <Wordmark />
        <p>Built for Merry Shipmas 2026.</p>
        <nav aria-label="Footer navigation">
          <Link href="/privacy">Privacy</Link>
          <a href="/downloads/bodi-extension.zip" download>Get the extension <Arrow /></a>
        </nav>
      </div>
    </footer>
  );
}
