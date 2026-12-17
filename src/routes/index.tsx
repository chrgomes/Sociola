import { createFileRoute } from "@tanstack/react-router";
import { LandingPage } from "@/components/sociola/landing";

export const Route = createFileRoute("/")({
  loader: () => ({ year: new Date().getFullYear() }),
  component: LandingPage,
});
