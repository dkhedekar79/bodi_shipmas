import { Suspense } from "react";
import type { Metadata } from "next";
import Dashboard from "./dashboard";

export const metadata: Metadata = { title: "Dashboard · Bodi" };
export default function DashboardPage() { return <Suspense><Dashboard /></Suspense>; }
