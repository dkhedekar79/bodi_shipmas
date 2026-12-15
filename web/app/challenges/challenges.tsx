"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AppShell, Spinner } from "../app-shell";
import type { Me } from "../app-client";
import { api, ApiError } from "../lib-client";
import { normalizeChallengeCode, type Challenge } from "@/lib/challenges";
import "./challenges.css";

type ChallengeData = { user: Me; groups: Challenge[] };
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

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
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
            <p className="lede">Lock in with friends and see who completes the most focus sessions.</p>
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
              <p className="challenge-sharing">Members can see your Bodi name, completed lock-ins and when you’re focusing.</p>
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

function GroupBoard({ group, viewerId }: { group: Challenge; viewerId: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  const active = group.members.filter(member => member.focusing).length;
  const scoreRanks = new Map<number, number>();
  group.members.forEach((member, index) => {
    if (!scoreRanks.has(member.lockIns)) scoreRanks.set(member.lockIns, index + 1);
  });
  const code = group.inviteCode.match(/.{4}/g)!.join("-");
  const copy = async (kind: "link" | "code") => {
    const link = new URL("/challenges", window.location.origin);
    link.searchParams.set("invite", group.inviteCode);
    try {
      await navigator.clipboard.writeText(kind === "link" ? link.href : code);
      setCopyStatus(kind === "link" ? "Invite link copied." : "Invite code copied.");
    } catch {
      setCopyStatus("Copy the invite code from the field above.");
    }
  };

  return (
    <section className="challenge-board" aria-labelledby="challenge-title">
      <header className="challenge-board-header">
        <div>
          <h2 id="challenge-title">{group.name}</h2>
          <p>{plural(group.members.length, "member")} <span aria-hidden="true">·</span> <span className="challenge-presence" data-active={active > 0}>{active} focusing now</span></p>
        </div>
        <Link href="/lockin" className="btn-main">{group.members.find(member => member.id === viewerId)?.focusing ? "Return to focus" : "Lock in"}</Link>
      </header>

      <div className="challenge-board-grid">
        <section className="challenge-ranking" aria-labelledby="challenge-ranking-title">
          <h3 id="challenge-ranking-title">Leaderboard</h3>
          <p>One point per lock-in completed since joining.</p>
          <ol>
            {group.members.map(member => {
              const rank = scoreRanks.get(member.lockIns);
              const isYou = member.id === viewerId;
              const name = member.name || (isYou ? "You" : "Bodi member");
              return (
                <li key={member.id}>
                  <span className="challenge-rank" aria-label={`Rank ${rank}`}>{rank}</span>
                  <span className="challenge-avatar" aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>
                  <div className="challenge-member">
                    <strong>{name}{isYou && member.name && <small> (you)</small>}</strong>
                    {member.focusing && <span className="challenge-presence" data-active="true">Focusing</span>}
                  </div>
                  <span className="challenge-score" data-leading={rank === 1 && member.lockIns > 0}>{plural(member.lockIns, "lock-in")}</span>
                </li>
              );
            })}
          </ol>
        </section>
        <aside className="challenge-invite" aria-labelledby="challenge-invite-title">
          <h3 id="challenge-invite-title">Invite friends</h3>
          <div className="field">
            <label htmlFor="challenge-share-code">Invite code</label>
            <input id="challenge-share-code" value={code} readOnly onFocus={event => event.currentTarget.select()} />
          </div>
          <div className="challenge-copy">
            <button type="button" className="btn-quiet" onClick={() => void copy("link")}>Copy link</button>
            <button type="button" className="btn-quiet" onClick={() => void copy("code")}>Copy code</button>
          </div>
          <p className="challenge-message" role="status">{copyStatus}</p>
        </aside>
      </div>
    </section>
  );
}
