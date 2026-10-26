import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordScreen } from "@/components/marquee/login-screen";

export const Route = createFileRoute("/reset-password")({ component: ResetPasswordScreen });
