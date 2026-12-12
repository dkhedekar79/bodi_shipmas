import type { Viewport } from "next";
import Spotlight from "./spotlight";

export const viewport: Viewport = { themeColor: "#f5f4fb" };

export default function Home() {
  return <Spotlight />;
}
