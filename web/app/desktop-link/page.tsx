import type { Metadata } from "next";
import DesktopLink from "./desktop-link";

export const metadata: Metadata = { title: "Link your desktop pet · Bodi", robots: { index: false } };

export default function DesktopLinkPage() { return <DesktopLink />; }
