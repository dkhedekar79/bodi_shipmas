import type { Metadata } from "next";
import FocusWorkspace from "../focus-workspace";
import NebiusDemo from "../nebius-demo";
import Demo from "../demo";
import { SiteFooter, SiteHeader } from "../site-chrome";

export const metadata: Metadata = { title: "Focus studio · Bodi" };

export default function FocusPage() {
  return (
    <>
      <SiteHeader />
      <main>
        <FocusWorkspace />
        <section className="playground" id="playground">
          <div className="site-width">
            <div className="editorial-heading">
              <div><p className="section-label"><i /> Playground</p><h2>Try it out.</h2></div>
              <p>Build a focus plan or simulate a distraction. Both work without the extension.</p>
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
