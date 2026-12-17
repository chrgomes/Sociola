import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordScreen } from "@/components/sociola/login-screen";

export const Route = createFileRoute("/reset-password")({ component: ResetPasswordScreen });
