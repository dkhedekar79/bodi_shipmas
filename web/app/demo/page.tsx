import type { Metadata, Viewport } from "next";
import Spotlight from "../spotlight";

export const viewport: Viewport = { themeColor: "#030917" };
export const metadata: Metadata = {
  title: "Bodi demo · Every feature, no download",
  description: "Watch Bodi plan a session, open your tabs, block distractions and track your focus. No extension needed.",
};

// A shareable link that opens the full demo over the home page.
export default function DemoPage() {
  return <Spotlight startWithDemo />;
}
