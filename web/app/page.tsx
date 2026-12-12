import type { Viewport } from "next";
import Home from "./home";

export const viewport: Viewport = { themeColor: "#f7f9f9" };

export default function Page() {
  return <Home />;
}
