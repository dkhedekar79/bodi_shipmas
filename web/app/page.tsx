import type { Metadata, Viewport } from "next";
import Spotlight from "./spotlight";

export const viewport: Viewport = { themeColor: "#030917" };
export const metadata: Metadata = {
  title: "Bodi · Your focus companion",
  description: "Text Bodi a task to open your tabs and start a focus timer. Keep useful pages open and get a gentle text when you reach for your phone.",
};

export default function Home() {
  return <Spotlight />;
}
