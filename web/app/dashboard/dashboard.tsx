"use client";
import Link from "next/link";
import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "../instrument-icon";
import { AppShell, Spinner } from "../app-shell";
import { clock, greeting, useLive, useNow, type Live } from "../app-client";
import { usePlans } from "../planner/plans";
import StartForm from "../start-form";

export default function Dashboard() {
  const { me, live, offline, reload } = useLive(4000);
  const { plans } = usePlans(me?.id ?? "");
  const selected = useSearchParams().get("plan");
  const plan = plans.find(p => !p.done && p.id === selected);
  const next = plans.find(p => !p.done);
  const router = useRouter();
  useEffect(() => { if (me && !me.onboarded) router.replace("/onboarding"); }, [me, router]);
  const devices = live?.connections;
  const configured = devices ? [devices.extensionPaired, devices.visionCalibrated, devices.phoneVerified].filter(Boolean).length : 0;
  const running = live?.session.status === "active" || live?.session.status === "break";
  return (
    <AppShell me={me} active="dashboard">
      {offline && <p className="offline-note" role="status">Can’t reach Bodi right now. Retrying…</p>}
      {!me?.onboarded || !live ? <Spinner /> : <div className="bridge">

        <div className="welcome">
          <p className="eyebrow">{new Date().toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"})}</p>
          <h1>{greeting()}{me.firstName ? <>, {me.firstName}</> : null}.</h1>
          {running ? <LiveSession live={live} /> : <>
            <StartForm key={plan?.id} initial={plan} conns={live.connections} onStarted={async (task) => {
              await reload();
              router.push(plan && task === plan.task ? `/lockin?plan=${plan.id}` : "/lockin");
            }}/>
            <Link className="queue-link" href={next && !plan ? `/dashboard?plan=${next.id}` : "/planner"}>
              <Icon name="planner" size={16}/><span>{next && !plan ? `Use next task · ${next.task}` : plan ? "Back to planner" : "Plan your tasks"}</span><Icon name="arrow" size={15}/>
            </Link>
          </>}
        </div>
        <Link href="/account#devices" className="systems"><Icon name="devices" size={18}/> Devices <span>{configured} of 3 set up</span></Link>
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
