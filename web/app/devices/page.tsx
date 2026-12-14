import type { Metadata } from "next";
import Devices from "./devices";

export const metadata: Metadata = { title: "Devices · Bodi" };
export default function DevicesPage() { return <Devices />; }
