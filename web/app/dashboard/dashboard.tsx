"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell, DeviceChips, Spinner } from "../app-shell";
import { clock, greeting, useLive, useNow, type Live } from "../app-client";
import { usePlans } from "../planner/plans";
import Copilot from "./copilot";
import StartForm from "../start-form";

export default function Dashboard() {
  const { me, live, offline, reload } = useLive(4000);
  const { plans } = usePlans(me?.id ?? "");
  const selected = useSearchParams().get("plan");
  const plan = plans.find(p => !p.done && p.id === selected);
  const next = plans.find(p => !p.done);
  const router = useRouter();
  useEffect(() => { if (me && !me.onboarded) router.replace("/onboarding"); }, [me, router]);
  const running = live?.session.status === "active" || live?.session.status === "break";
  return (
    <AppShell me={me} active="dashboard">
      {offline && <p className="offline-note" role="status">Can’t reach Bodi right now. Retrying…</p>}
      {!me?.onboarded || !live ? <Spinner /> : <div className="bridge">
        <Copilot live={live} />
        <div className="welcome">
          <p className="eyebrow">{new Date().toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"})}</p>
          <h1>{greeting()}{me.firstName ? <>, <br/>{me.firstName}</> : null}.</h1>
          {running ? <LiveSession live={live} /> : <>
            <StartForm key={plan?.id} initial={plan} conns={live.connections} onStarted={async (task) => {
              await reload();
              router.push(plan && task === plan.task ? `/lockin?plan=${plan.id}` : "/lockin");
            }}/>
            <Link className="queue-link" href={next && !plan ? `/dashboard?plan=${next.id}` : "/planner"}>
              {next && !plan ? `Use next task · ${next.task}` : plan ? "Back to planner" : "Plan your tasks"} <span className="arrow-icon arrow-up" aria-hidden="true" />
            </Link>
          </>}
        </div>
        <Link href="/devices" className="systems"><DeviceChips conns={live.connections}/><span>Devices <span className="arrow-icon arrow-up" aria-hidden="true" /></span></Link>
      </div>}
    </AppShell>
  );
}

function LiveSession({ live }: { live: Live }) {
  const now = useNow();
  const { status, endsAt, task } = live.session;
  return <section className="live-session">
    <p>{status === "break" ? "On a break" : "Focusing on"} · {task}</p>
    <strong>{now ? clock(Date.parse(endsAt) - now) : "--:--"}</strong>
    <Link className="btn-main" href="/lockin">Return to session <span className="arrow-icon arrow-up" aria-hidden="true" /></Link>
  </section>;
}
