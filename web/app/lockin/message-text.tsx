// Chat text with web addresses turned into links that open in a new tab. Only http(s) URLs become
// links; everything else stays plain text (React escapes it), so a reply can't inject markup.
const URL_PATTERN = /https?:\/\/[^\s<>"]+/g;
const TRAILING = /[).,;:!?'"]+$/;
const LABEL_MAX = 48;

type Part = { text: string; href?: string };

export function splitLinks(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_PATTERN)) {
    const raw = m[0];
    const url = raw.replace(TRAILING, "");
    const start = m.index ?? 0;
    let href: string | undefined;
    try { const u = new URL(url); if (u.protocol === "https:" || u.protocol === "http:") href = u.href; } catch { /* not a URL */ }
    if (!href) continue;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: url, href });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** A readable label: host and path, without "https://www." and shortened when long. */
export function linkLabel(href: string): string {
  try {
    const u = new URL(href);
    const label = (u.hostname.replace(/^www\./, "") + decodeURIComponent(u.pathname).replace(/\/$/, "")).replace(/\s+/g, " ");
    return label.length > LABEL_MAX ? `${label.slice(0, LABEL_MAX - 1)}…` : label;
  } catch {
    return href;
  }
}

export default function MessageText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) => p.href
        ? <a key={i} className="msg-link" href={p.href} target="_blank" rel="noopener noreferrer" title={p.href}>{linkLabel(p.href)}</a>
        : <span key={i}>{p.text}</span>)}
    </>
  );
}
