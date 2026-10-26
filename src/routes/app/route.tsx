import { createFileRoute, Outlet } from "@tanstack/react-router";
import { WorkspaceProvider } from "@/components/marquee/provider";

export const Route = createFileRoute("/app")({
  component: function AppLayout() {
    return (
      <WorkspaceProvider>
        <Outlet />
      </WorkspaceProvider>
    );
  },
});
