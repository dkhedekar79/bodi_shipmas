import type { Metadata } from "next";
import AuthForm from "../auth-form";

export const metadata: Metadata = { title: "Log in · Bodi" };
export default function LoginPage() { return <AuthForm mode="login" />; }
