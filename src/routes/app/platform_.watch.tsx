import { createFileRoute } from "@tanstack/react-router";
import { WatchDesk } from "@/components/marquee/platform-watch";

export const Route = createFileRoute("/app/platform_/watch")({ component: WatchDesk });
