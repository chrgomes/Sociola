import { createFileRoute } from "@tanstack/react-router";
import { FirstPasswordScreen } from "@/components/marquee/login-screen";

export const Route = createFileRoute("/first-password")({ component: FirstPasswordScreen });
