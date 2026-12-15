import { Suspense } from "react";
import type { Metadata } from "next";
import Vision from "./vision";

export const metadata: Metadata = { title: "Bodi Vision · Bodi" };
export default function VisionPage() { return <Suspense><Vision /></Suspense>; }
