import type { Viewport } from "next";
import Spotlight from "./spotlight";

export const viewport: Viewport = { themeColor: "#f4f7f7" };

export default function Home() {
  return <Spotlight />;
}
