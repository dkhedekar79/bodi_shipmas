import type { Metadata } from "next";
import Account from "./account";

export const metadata: Metadata = { title: "Settings · Bodi" };
export default function AccountPage() { return <Account />; }
