import { createFileRoute } from "@tanstack/react-router";
import { FirstPasswordScreen } from "@/components/sociola/login-screen";

export const Route = createFileRoute("/first-password")({ component: FirstPasswordScreen });
