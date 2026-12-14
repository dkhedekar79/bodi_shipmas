import { Suspense } from "react";
import type { Metadata } from "next";
import LockIn from "./lockin";

export const metadata: Metadata = { title: "Lock in · Bodi" };
export default function LockInPage() { return <Suspense><LockIn /></Suspense>; }
