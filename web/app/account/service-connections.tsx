"use client";

import { useEffect, useState } from "react";
import { CONNECTORS, connectorNames, isConnector, type Connector, type ConnectorItem } from "@/lib/connector-types";
import { api } from "../lib-client";

const endpoint = "/api/integrations/services";
const details: Record<Connector, { description: string; label: string; example: string }> = {
  classroom: { description: "Find published assignments and upcoming deadlines from your classes.", label: "Find assignments",
    example: "Open from Classroom: next" },
  meet: { description: "Find Google Meet links in the next seven days of your primary Google Calendar.", label: "Find meetings",
    example: "Open from Meet: next" },
  slack: { description: "Open a public channel you’ve joined or find a recent message by keyword. Bodi opens the original Slack link.", label: "Find channels",
    example: "Open from Slack: #design checklist" },
  discord: { description: "Find and open servers you’ve joined. This connection reads server names.", label: "Find servers",
    example: "Open from Discord: Shipmas" },
};

type Status = { enabled: Connector[]; connected: Connector[] };

function Connection({ provider, connected, enabled, onDisconnect }: {
  provider: Connector; connected: boolean; enabled: boolean; onDisconnect: (provider: Connector) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ items: ConnectorItem[]; limited?: boolean } | null>(null);
  const info = details[provider];

  async function act(action: "connect" | "disconnect" | "lookup") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const opts = { method: "POST", body: { action, provider, ...(action === "lookup" && { query }) } };
      if (action === "connect") {
        const { url } = await api<{ url: string }>(endpoint, opts);
        window.location.assign(url);
        return;
      }
      if (action === "lookup") setResults(await api<{ items: ConnectorItem[]; limited?: boolean }>(endpoint, opts));
      else {
        const { revoked } = await api<{ revoked: boolean }>(endpoint, opts);
        setResults(null);
        onDisconnect(provider);
        setNotice(revoked ? "Disconnected." : "Disconnected from Bodi. You can remove any remaining access in your provider’s settings.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  return (
    <div style={{ marginTop: 18 }}>
      <h3>{connectorNames[provider]}</h3>
      <p className="start-hint">{info.description}</p>
      <p role="status" className="start-hint">{notice || (connected ? "Connected" : enabled ? "" : "Unavailable on this installation")}</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      {enabled && !connected && <button type="button" className="btn-main" disabled={busy}
        onClick={() => void act("connect")}>Connect {connectorNames[provider]}</button>}
      {connected && <>
        <p className="start-hint">Try texting <strong>{info.example}</strong> from your linked phone.</p>
        <form onSubmit={event => { event.preventDefault(); void act("lookup"); }}>
          <div className="field"><label htmlFor={`filter-${provider}`}>Search or leave blank to browse</label>
            <input id={`filter-${provider}`} value={query} onChange={e => setQuery(e.target.value)}
              placeholder={provider === "slack" ? "#channel and optional keyword" : undefined} maxLength={160} />
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button className="btn-main" disabled={busy}>{info.label}</button>
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => void act("disconnect")}>Disconnect</button>
          </div>
        </form>
        {results && <div aria-live="polite">
          {results.items.length === 0 && <p className="start-hint">No matches in the results Bodi checked.</p>}
          {results.items.length > 0 && <ul>{results.items.map((item, index) =>
            <li key={`${item.url}-${index}`}><a className="link" href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
              {item.note && <> · {item.note}</>}</li>)}</ul>}
          {results.limited && <p className="start-hint">These results are partial. Try a more specific search.</p>}
        </div>}
      </>}
    </div>
  );
}

export default function ServiceConnections() {
  const [status, setStatus] = useState<Status | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api<Status>(endpoint).then(result => {
      setStatus(result);
      const url = new URL(window.location.href);
      const provider = url.searchParams.get("connection");
      if (!isConnector(provider)) return;
      const outcome = url.searchParams.get("result");
      if (outcome === "connected" || outcome === "already-connected") setNotice(`${connectorNames[provider]} is connected.`);
      else setError(outcome === "cancelled" ? "Connection cancelled." : `Couldn’t connect ${connectorNames[provider]}. Try again or check workspace approval.`);
      url.searchParams.delete("connection");
      url.searchParams.delete("result");
      window.history.replaceState(window.history.state, "", url);
    }).catch(() => setError("Couldn’t load the connections. Reload Settings to try again."));
  }, []);

  return (
    <section className="panel" id="work-connections" aria-labelledby="work-connections-title">
      <div className="panel-head"><h2 id="work-connections-title">Work and study connections</h2></div>
      <p className="start-hint">Connect only the services you want Bodi to use. Opening links by text needs paired Chrome and <a className="link" href="/downloads/bodi-extension.zip">Bodi for Chrome 0.14.2</a> or later.</p>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!status && !error && <p role="status">Checking connections…</p>}
      {status && CONNECTORS.map(provider => <Connection key={provider} provider={provider}
        enabled={status.enabled.includes(provider)} connected={status.connected.includes(provider)}
        onDisconnect={id => setStatus(current => current && { ...current, connected: current.connected.filter(value => value !== id) })} />)}
    </section>
  );
}
