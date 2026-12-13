import Link from "next/link";
import { Arrow } from "./site-chrome";

export function PolicySection({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return <section id={id} className="space-y-2 scroll-mt-24"><h2 className="text-2xl">{title}</h2><div className="space-y-2 text-ink2">{children}</div></section>;
}

export function PolicyHeading({ title, updated, children }: { title: string; updated: string; children?: React.ReactNode }) {
  return (
    <div className="policy-heading">
      <Link className="inline-action" href="/"><Arrow direction="left" /> Back to Bodi</Link>
      <h1>{title}</h1>
      <p>Last updated {updated}. {children}</p>
    </div>
  );
}
