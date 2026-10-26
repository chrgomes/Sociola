import { createFileRoute } from "@tanstack/react-router";
import { PlatformScreen } from "@/components/marquee/platform";

export const Route = createFileRoute("/app/platform")({ component: PlatformScreen });
