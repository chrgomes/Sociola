import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordScreen } from "@/components/sociola/login-screen";

export const Route = createFileRoute("/forgot-password")({ component: ForgotPasswordScreen });
