import { Suspense } from "react";
import type { Metadata } from "next";
import Onboarding from "./onboarding";

export const metadata: Metadata = { title: "Set up Bodi" };
export default function OnboardingPage() { return <Suspense><Onboarding /></Suspense>; }
