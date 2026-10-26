import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordScreen } from "@/components/marquee/login-screen";

export const Route = createFileRoute("/forgot-password")({ component: ForgotPasswordScreen });
