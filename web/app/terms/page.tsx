import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "../site-chrome";
import { PolicyHeading, PolicySection as S } from "../policy-parts";

export const metadata: Metadata = { title: "Terms of Service · Bodi", description: "The terms for using Bodi, your Bodi account and the Bodi Chrome extension." };

const SECTIONS: [string, string][] = [
  ["accept", "1. Agreeing to these terms"], ["account", "2. Your account"], ["service", "3. What Bodi does"],
  ["agent", "4. Bodi acting in your browser"], ["use", "5. Acceptable use"], ["content", "6. Your content"],
  ["health", "7. Not medical or academic advice"], ["availability", "8. Availability and changes"],
  ["liability", "9. Disclaimers and liability"], ["ending", "10. Ending your account"], ["contact", "11. Changes and contact"],
];

export default function Terms() {
  return (
    <>
      <SiteHeader />
      <main className="site-width policy">
        <PolicyHeading title="Terms of Service" updated="13 December 2026">Version 2026-12-13. Please read these; they&apos;re short.</PolicyHeading>
        <div className="policy-body">
          <nav aria-label="Contents" className="policy-toc">
            <p>Contents</p>
            <ol>{SECTIONS.map(([id, t]) => <li key={id}><a className="link" href={`#${id}`}>{t}</a></li>)}</ol>
          </nav>
          <S id="accept" title="1. Agreeing to these terms">
            <p>These terms are an agreement between you and the Bodi team (&quot;Bodi&quot;, &quot;we&quot;) for the Bodi website, your Bodi account, the Bodi Chrome extension and texting Bodi (together, the &quot;service&quot;). By creating an account or using the service you agree to them and to our <Link className="link" href="/privacy">Privacy Policy</Link>. If you don&apos;t agree, don&apos;t use Bodi.</p>
            <p>You must be at least 13 years old. If you are under 18, or under the age of digital consent where you live, you confirm a parent or guardian has agreed to these terms with you.</p>
          </S>
          <S id="account" title="2. Your account">
            <p>Give us a real email address and keep your password to yourself. You&apos;re responsible for what happens under your account. One account per person; don&apos;t share it or sign in as someone else. Tell us if you think someone else has access.</p>
          </S>
          <S id="service" title="3. What Bodi does">
            <p>Bodi is a study and focus companion. It runs timed focus sessions, notices when you drift (through the Chrome extension, the optional on-device camera check and your phone), nudges you back, and keeps a history of your sessions. Its judgements are automatic and can be wrong: a useful page might be flagged, or a distraction missed. Use your own judgement.</p>
          </S>
          <S id="agent" title="4. Bodi acting in your browser">
            <p>When you ask, Bodi&apos;s agent can open tabs, read pages, click, scroll and type in Chrome on your behalf. You are responsible for the requests you give it, and for checking what it did. Bodi will not type into password or payment fields, and it won&apos;t press buy, pay, delete, post or send unless your request asks for exactly that. Even so, AI can misread a page or a request. Don&apos;t ask Bodi to do anything you wouldn&apos;t be comfortable undoing yourself, and don&apos;t rely on it for anything where a mistake would be costly.</p>
          </S>
          <S id="use" title="5. Acceptable use">
            <p>Don&apos;t use Bodi to break the law, cheat on assessments in ways your school forbids, harass anyone, or access accounts, sites or data you aren&apos;t allowed to. Don&apos;t attack, overload, scrape or reverse-engineer the service, get around its limits, or use the agent to spam, buy, post or message at scale. Don&apos;t point the camera feature at anyone who hasn&apos;t agreed to it. We may suspend accounts that do these things.</p>
          </S>
          <S id="content" title="6. Your content">
            <p>What you type into Bodi (task names, requests, messages) stays yours. You give us permission to store and process it only to run the service for you, as described in the Privacy Policy. We don&apos;t sell it or use it for advertising. Bodi, its mascot, design and code are ours or our licensors&apos; and these terms don&apos;t give you rights to them beyond using the service.</p>
          </S>
          <S id="health" title="7. Not medical or academic advice">
            <p>Focus scores, streaks and nudges are encouragement, not a diagnosis or assessment. Bodi isn&apos;t a medical, mental-health or educational service. If focus or wellbeing is a real struggle, talk to someone you trust or a professional. Take breaks, and stop using the camera feature if it makes you uncomfortable.</p>
          </S>
          <S id="availability" title="8. Availability and changes">
            <p>Bodi is a new product, built for Merry Shipmas 2026. We may change, pause or discontinue features, and the service may sometimes be unavailable or lose data. Keep your own copies of anything important. The service is free today; if that changes, we&apos;ll tell you before you&apos;re charged anything.</p>
          </S>
          <S id="liability" title="9. Disclaimers and liability">
            <p>The service is provided &quot;as is&quot; and &quot;as available&quot;, without warranties of any kind, to the extent the law allows. To the extent the law allows, Bodi isn&apos;t liable for indirect or consequential losses, lost data, missed deadlines or grades, or anything done by the agent at your request, and our total liability is limited to the greater of what you paid us in the last 12 months or £50. Nothing in these terms limits rights you have under consumer law that can&apos;t be limited.</p>
          </S>
          <S id="ending" title="10. Ending your account">
            <p>You can delete your account at any time from <Link className="link" href="/account">Account &amp; devices</Link>; this deletes your data straight away. We may suspend or close accounts that break these terms or put the service or others at risk. Sections 6, 9 and 11 continue after your account ends.</p>
          </S>
          <S id="contact" title="11. Changes and contact">
            <p>If we change these terms in a meaningful way, we&apos;ll update the version above and ask you to accept them again before you continue. Questions: open an issue on the project&apos;s GitHub page.</p>
          </S>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
