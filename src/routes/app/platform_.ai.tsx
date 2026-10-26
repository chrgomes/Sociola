import { createFileRoute } from "@tanstack/react-router";
import { AiDesk } from "@/components/marquee/platform-control-ui";

export const Route = createFileRoute("/app/platform_/ai")({ component: AiDesk });
