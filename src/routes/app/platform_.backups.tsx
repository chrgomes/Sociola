import { createFileRoute } from "@tanstack/react-router";
import { BackupView } from "@/components/sociola/platform-desks";

export const Route = createFileRoute("/app/platform_/backups")({ component: BackupView });
