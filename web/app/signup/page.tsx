import type { Metadata } from "next";
import AuthForm from "../auth-form";

export const metadata: Metadata = { title: "Create your account · Bodi" };
export default function SignupPage() { return <AuthForm mode="signup" />; }
