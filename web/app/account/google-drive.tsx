"use client";

import Script from "next/script";
import { useCallback, useEffect, useState } from "react";
import type { DriveFile } from "@/lib/google-drive";
import { api } from "../lib-client";

const endpoint = "/api/integrations/google-drive";
const mimeTypes = "application/vnd.google-apps.document,application/vnd.google-apps.presentation,application/pdf";

type PickerView = { setMimeTypes(types: string): PickerView };
type PickerBuilder = {
  addView(view: PickerView): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(projectNumber: string): PickerBuilder;
  setOrigin(origin: string): PickerBuilder;
  setCallback(callback: (result: { action: string }) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void; dispose(): void };
};
type PickerWindow = Window & {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void; ontimeout: () => void; timeout: number }): void };
  google?: { picker: {
    DocsView: new () => PickerView;
    PickerBuilder: new () => PickerBuilder;
    Feature: { MULTISELECT_ENABLED: string };
    Action: { PICKED: string; CANCEL: string };
  } };
};

export default function GoogleDrivePanel() {
  const [state, setState] = useState<{ enabled: boolean; connected: boolean } | null>(null);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshFiles = useCallback(async () => {
    try {
      const result = await api<{ files: DriveFile[]; truncated: boolean }>(endpoint, { method: "POST", body: { action: "files" } });
      setFiles(result.files);
      setTruncated(result.truncated);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t load your Drive files.");
    }
  }, []);

  useEffect(() => {
    api<{ enabled: boolean; connected: boolean }>(endpoint)
      .then(status => {
        const url = new URL(window.location.href);
        const result = url.searchParams.get("drive");
        if (result) {
          if (result === "connected" && status.connected) setNotice("Google Drive connected. Choose the files you want Bodi to use.");
          else setError(result === "cancelled" ? "Google Drive connection was cancelled." : "Couldn’t connect Google Drive. Please try again.");
          url.searchParams.delete("drive");
          window.history.replaceState(window.history.state, "", url);
        }
        setState(status);
        if (status.connected) void refreshFiles();
      })
      .catch(() => setError("Couldn’t load the Google Drive connection. Reload Settings to try again."));
  }, [refreshFiles]);

  async function connect() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ url: string }>(endpoint, { method: "POST", body: { action: "connect" } });
      window.location.assign(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t connect Google Drive.");
      setBusy(false);
    }
  }

  async function chooseFiles() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const google = (window as PickerWindow).google;
      if (!google?.picker) throw new Error("Google’s file picker couldn’t load. Reload Settings to try again.");
      const auth = await api<{ token: string; key: string; projectNumber: string }>(endpoint, { method: "POST", body: { action: "picker" } });
      const picker = new google.picker.PickerBuilder()
        .addView(new google.picker.DocsView().setMimeTypes(mimeTypes))
        .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(auth.token).setDeveloperKey(auth.key).setAppId(auth.projectNumber).setOrigin(window.location.origin)
        .setCallback(result => {
          if (result.action !== google.picker.Action.PICKED && result.action !== google.picker.Action.CANCEL) return;
          picker.dispose();
          if (result.action === google.picker.Action.PICKED) void refreshFiles().finally(() => setBusy(false));
          else setBusy(false);
        }).build();
      picker.setVisible(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t open the Google Drive file picker.");
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ revoked: boolean }>(endpoint, { method: "DELETE" });
      setState({ enabled: true, connected: false });
      setFiles([]);
      setLoaded(false);
      setNotice(result.revoked ? "Google Drive disconnected." : "Disconnected from Bodi. You can remove any remaining access in your Google Account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t disconnect Google Drive.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" id="google-drive" aria-labelledby="google-drive-title">
      <div className="panel-head"><h2 id="google-drive-title">Google Drive and Slides</h2></div>
      <p className="start-hint">Choose the Docs, Slides and PDFs Bodi can find for you. Bodi can open them in paired Chrome and text a short excerpt from a Doc or Slides when you ask from your linked phone.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status" className="start-hint">{notice} {notice.includes("remaining access") && <a className="link" href="https://myaccount.google.com/permissions">Manage access</a>}</p>}
      {state === null && !error && <p className="start-hint" role="status">Checking connection…</p>}
      {state && !state.enabled && <p className="start-hint">Google Drive is unavailable on this installation.</p>}
      {state?.enabled && !state.connected && (
        <button type="button" className="btn-main" onClick={() => void connect()} disabled={busy}>{busy ? "Opening Google…" : "Connect Google Drive"}</button>
      )}
      {state?.connected && (
        <>
          <Script src="https://apis.google.com/js/api.js" onReady={() => {
            const fail = () => setError("Google’s file picker couldn’t load. Reload Settings to try again.");
            const gapi = (window as PickerWindow).gapi;
            if (!gapi) { fail(); return; }
            gapi.load("picker", { callback: () => setReady(true), onerror: fail, ontimeout: fail, timeout: 8000 });
          }} onError={() => setError("Google’s file picker couldn’t load. Reload Settings to try again.")} />
          <p className="start-hint">Connected. Text <strong>Find in Drive: Biology Notes</strong> or <strong>Open from Drive: Biology Notes</strong> to try it. Opening files requires <a className="link" href="/downloads/bodi-extension.zip">Bodi for Chrome 0.14.1 or later</a>.</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button type="button" className="btn-main" onClick={() => void chooseFiles()} disabled={busy || !ready}>Choose files</button>
            <button type="button" className="btn-quiet" onClick={() => void disconnect()} disabled={busy}>Disconnect</button>
          </div>
          {loaded && files.length === 0 && <p className="start-hint">Choose a file to get started.</p>}
          {files.length > 0 && (
            <details style={{ marginTop: 14 }}>
              <summary>{files.length}{truncated ? "+" : ""} accessible files</summary>
              <ul>{files.map(file => <li key={file.id}><a className="link" href={file.url} target="_blank" rel="noreferrer">{file.name}</a></li>)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
