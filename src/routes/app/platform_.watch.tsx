import { createFileRoute } from "@tanstack/react-router";
import { WatchDesk } from "@/components/sociola/platform-watch";

export const Route = createFileRoute("/app/platform_/watch")({ component: WatchDesk });
