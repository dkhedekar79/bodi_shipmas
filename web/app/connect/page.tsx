import { connection } from "next/server";
import { Suspense } from "react";
import { messagingNumbers } from "@/lib/messaging";
import PhoneSetup from "./phone-setup";

async function ConfiguredSetup() {
  await connection();
  return <PhoneSetup numbers={messagingNumbers()} />;
}

export default function ConnectPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-lg px-5 py-12 text-ink2">Loading your Bodi link…</main>}>
      <ConfiguredSetup />
    </Suspense>
  );
}
