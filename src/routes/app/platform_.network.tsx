import { createFileRoute } from "@tanstack/react-router";
import { NetworkDesk } from "@/components/marquee/platform-desks";

export const Route = createFileRoute("/app/platform_/network")({ component: NetworkDesk });
