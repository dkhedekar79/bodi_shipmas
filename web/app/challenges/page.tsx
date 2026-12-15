import { Suspense } from "react";
import type { Metadata } from "next";
import Challenges from "./challenges";

export const metadata: Metadata = { title: "Group Challenges · Bodi" };

export default function ChallengesPage() {
  return <Suspense><Challenges /></Suspense>;
}
