import type { Viewport } from "next";
import Spotlight from "./spotlight";
import { HomeEntry } from "./auth-links";

export const viewport: Viewport = { themeColor: "#f4f7f7" };

export default function Home() {
  return <><Spotlight /><HomeEntry /></>;
}
