import type { Metadata } from "next";
import Link from "next/link";
import NebiusDemo from "../nebius-demo";
import Demo from "../demo";
import OpenStudio, { AutoOpenStudio } from "../open-studio";
import { Arrow, SiteFooter, SiteHeader } from "../site-chrome";

export const metadata: Metadata = { title: "Focus Studio · Bodi" };

export default function FocusPage() {
  return (
    <>
      <SiteHeader />
      <AutoOpenStudio />
      <main>
        <section className="studio" id="start">
          <div className="site-width">
            <p className="section-label"><i /> Focus Studio</p>
            <h1 className="studio-handoff">Your Focus Studio lives in Chrome.</h1>
            <p className="studio-handoff-copy">Bodi’s timer, tabs, blocking and Vision all run in the Chrome extension, so there’s one studio and it stays put in its own tab. If Bodi is installed it opens now. If not, setup takes about five minutes.</p>
            <div className="studio-handoff-actions">
              <OpenStudio className="site-button">Open Focus Studio <Arrow /></OpenStudio>
              <Link className="inline-action" href="/setup">Set up Bodi <Arrow /></Link>
            </div>
          </div>
        </section>
        <section className="playground" id="playground">
          <div className="site-width">
            <div className="editorial-heading">
              <div><p className="section-label"><i /> Playground</p><h2>Try it out.</h2></div>
              <p>Preview a focus plan or simulate a distraction. These are demos and don’t need the extension.</p>
            </div>
            <NebiusDemo />
            <Demo />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
