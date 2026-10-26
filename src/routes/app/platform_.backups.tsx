import { createFileRoute } from "@tanstack/react-router";
import { BackupView } from "@/components/marquee/platform-desks";

export const Route = createFileRoute("/app/platform_/backups")({ component: BackupView });
