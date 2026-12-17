import { createFileRoute } from "@tanstack/react-router";
import { LibraryScreen } from "@/components/sociola/desk";

export const Route = createFileRoute("/app/library")({ component: LibraryScreen });
