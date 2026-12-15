"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AppShell, Spinner } from "../app-shell";
import type { Me } from "../app-client";
import { api, ApiError } from "../lib-client";
import { normalizeChallengeCode, type RankedChallenge } from "@/lib/challenges";
import { GroupBoard } from "./board";
import "./challenges.css";

type ChallengeData = { user: Me; groups: RankedChallenge[] };
type LoadState = { kind: "ready"; data: ChallengeData } | { kind: "loading" | "signedOut" | "failed" };
type Action = "create" | "join";

const endpoint = "/api/challenges";

function actionError(error: unknown, action: Action) {
  if (error instanceof ApiError) {
    if (error.status === 429) return "Too many tries. Wait a minute and try again.";
    if (error.status === 401) return "Your workspace has expired. Open Bodi setup and try again.";
    if (error.status < 500) return error.message;
  }
  return action === "create" ? "Couldn’t create the group. Try again." : "Couldn’t join the group. Try again.";
}

export default function Challenges() {
  const params = useSearchParams();
  const invite = params.get("invite");
  const validInvite = normalizeChallengeCode(invite);
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [selected, setSelected] = useState<string>();
  const [manage, setManage] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");
  const [offline, setOffline] = useState(false);
  const request = useRef({ id: 0 });

  const load = useCallback(async () => {
    const current = ++request.current.id;
    try {
      const data = await api<ChallengeData>(endpoint);
      if (current !== request.current.id) return;
      setState({ kind: "ready", data });
      setOffline(false);
    } catch (error) {
      if (current !== request.current.id) return;
      if (error instanceof ApiError && error.status === 401) {
        setState({ kind: "signedOut" });
        return;
      }
      setState(previous => previous.kind === "ready" ? previous : { kind: "failed" });
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    const sequence = request.current;
    // The asynchronous response supplies the state for a newly opened page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const interval = setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      sequence.id++;
    };
  }, [load]);

  const submit = (action: Action) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setNotice("");
    setPending(action);
    try {
      const { id } = await api<{ id: string }>(endpoint, {
        method: "POST",
        body: action === "create" ? { action, name: form.get("name") } : { action, code: form.get("code") },
      });
      setSelected(id);
      setManage(false);
      if (action === "join" && invite !== null) router.replace("/challenges", { scroll: false });
      await load();
      setNotice(action === "create" ? "Group created." : "You’re in the group.");
    } catch (error) {
      setNotice(actionError(error, action));
    } finally {
      setPending(null);
    }
  };

  const data = state.kind === "ready" ? state.data : null;
  const groups = data?.groups ?? [];
  const group = groups.find(candidate => candidate.id === selected) ?? groups[0];
  const showForms = !group || manage || invite !== null;
  const onboarding = validInvite ? `/onboarding?challenge=${validInvite}` : "/onboarding";

  return (
    <AppShell me={data?.user ?? null} active="challenges">
      <div className="challenges">
        <header className="challenges-header">
          <div>
            <h1>Group Challenges</h1>
            <p className="lede">Lock in with friends and compete on one Focus Score, built from how well you actually focus.</p>
          </div>
          {group && invite === null && (
            <button type="button" className="btn-quiet" aria-expanded={showForms} aria-controls="challenge-forms"
              onClick={() => { setManage(!manage); setNotice(""); }}>
              {manage ? "Close group forms" : "Create or join"}
            </button>
          )}
        </header>

        {state.kind === "loading" && <Spinner label="Loading groups" />}
        {state.kind === "failed" && (
          <div className="challenge-access">
            <p role="alert">Couldn’t load your groups.</p>
            <button type="button" className="btn-quiet" onClick={() => void load()}>Try again</button>
          </div>
        )}
        {state.kind === "signedOut" && (
          <section className="challenge-access">
            <h2>{validInvite ? "You’re invited to a group" : "Start a Bodi workspace"}</h2>
            <p>{validInvite ? "Set up Bodi in this browser to join your friends." : "Set up Bodi in this browser to create or join a group."}</p>
            <Link className="btn-main" href={onboarding}>{validInvite ? "Set up Bodi to join" : "Set up Bodi"}</Link>
          </section>
        )}

        {data && (
          <>
            {offline && <p className="challenge-message" role="status">Can’t refresh the leaderboard. Retrying…</p>}
            <p className="challenge-message" role="status">{notice}</p>
            <div id="challenge-forms" hidden={!showForms} className={invite === null ? "challenge-forms" : "challenge-forms is-invite"}>
              {invite === null && <form onSubmit={submit("create")}>
                <h2>Create a group</h2>
                <div className="field">
                  <label htmlFor="challenge-name">Group name</label>
                  <input id="challenge-name" name="name" placeholder="e.g. Study Crew" maxLength={60} required />
                </div>
                <button className="btn-main" disabled={pending !== null}>{pending === "create" ? "Creating…" : "Create group"}</button>
              </form>}
              <form onSubmit={submit("join")}>
                <h2>{validInvite ? "Join your friends" : "Join a group"}</h2>
                <div className="field">
                  <label htmlFor="challenge-code">Invite code</label>
                  <input key={invite} id="challenge-code" name="code" defaultValue={validInvite ?? ""} placeholder="Enter a 12-character code"
                    maxLength={32} autoCapitalize="characters" autoComplete="off" spellCheck={false} required />
                  {invite !== null && !validInvite && <small>This link has an invalid code. Ask a friend for a fresh invite.</small>}
                </div>
                <button className="btn-main" disabled={pending !== null}>{pending === "join" ? "Joining…" : "Join group"}</button>
              </form>
              <p className="challenge-sharing">Members see your Bodi name, your Focus Score and its numbers (focus time, focus %, distractions, streak) and when you’re focusing. Task names and sites stay private.</p>
            </div>

            {groups.length > 1 && (
              <nav className="challenge-picker" aria-label="Your groups">
                {groups.map(item => (
                  <button type="button" key={item.id} aria-pressed={group.id === item.id}
                    onClick={() => { setSelected(item.id); setNotice(""); }}>{item.name}</button>
                ))}
              </nav>
            )}
            {group && <GroupBoard key={group.id} group={group} viewerId={data.user.id} />}
          </>
        )}
      </div>
    </AppShell>
  );
}
