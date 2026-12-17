import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { bootstrap, loadSample, passwordStatus } from "@/lib/sociola/api";
import { Shell } from "@/components/sociola/shell";
import { WorkspaceContext } from "@/components/sociola/store";
import { Button } from "@/components/sociola/ui";
import { can } from "@/lib/sociola/domain";

function Skeleton() {
  return (
    <div className="min-h-dvh bg-paper p-6">
      <div className="h-9 w-36 animate-pulse rounded-lg bg-chip" />
      <div className="mt-8 grid max-w-3xl gap-3">
        <div className="h-28 animate-pulse rounded-3xl bg-chip" />
        <div className="h-28 animate-pulse rounded-3xl bg-chip" />
      </div>
    </div>
  );
}

const ORG_KEY = "sociola-org";

function storedOrg(): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(ORG_KEY);
  } catch {
    return null;
  }
}

const noSubscription = () => () => {};
/** False on the server and while hydrating, true after. */
function useHydrated() {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  const client = useQueryClient();
  // The stored workspace is only read in the browser. Nothing here renders
  // until hydration is done (`ready`), so server and client markup match.
  const [orgId, setOrgId] = useState<string | null>(storedOrg);
  const ready = useHydrated();

  const query = useQuery({
    queryKey: ["boot", orgId],
    enabled: Boolean(user) && ready,
    queryFn: () => bootstrap({ data: { orgId } }),
  });
  const password = useQuery({
    queryKey: ["password-status", user?.id],
    enabled: Boolean(user),
    queryFn: () => passwordStatus(),
  });
  const seeded = useRef(false);

  useEffect(() => {
    const data = query.data;
    if (!data || seeded.current) return;
    if (data.posts.length > 0 || data.brands.length > 0) return;
    if (!can(data.role, "write", data.access)) return;
    seeded.current = true;
    void loadSample({ data: { orgId: data.org.id } }).then(() => client.invalidateQueries());
  }, [query.data, client]);

  // The server may open a different workspace than the stored one (for
  // example after access was removed). Follow it, and remember it.
  const openedOrg = query.data?.org.id;
  if (openedOrg && orgId && orgId !== openedOrg) setOrgId(openedOrg);
  useEffect(() => {
    if (!openedOrg) return;
    try {
      localStorage.setItem(ORG_KEY, openedOrg);
    } catch {
      /* ignore */
    }
  }, [openedOrg]);

  useEffect(() => {
    if (password.data?.mustChange) window.location.assign("/first-password");
  }, [password.data]);

  if (isPending || !ready || (user && (query.isLoading || password.isLoading)) || password.data?.mustChange) return <Skeleton />;
  if (!user) return <RedirectToSignIn />;
  if (query.isError || !query.data) {
    const message = query.error instanceof Error ? query.error.message : "The workspace could not be opened.";
    if (message.toLowerCase().includes("unauthorized")) return <RedirectToSignIn />;
    return (
      <div className="grid min-h-dvh place-items-center bg-paper p-6">
        <div className="max-w-md">
          <h1 className="font-display text-3xl">Workspace unavailable</h1>
          <p className="mt-2 text-sm text-muted">{message}</p>
          <Button className="mt-4" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const boot = query.data;
  async function reload() {
    await client.invalidateQueries();
  }
  function chooseOrg(next: string | null) {
    try {
      if (next) localStorage.setItem(ORG_KEY, next);
      else localStorage.removeItem(ORG_KEY);
    } catch {
      /* ignore */
    }
    setOrgId(next);
  }

  return (
    <WorkspaceContext.Provider value={{ boot, reload, chooseOrg }}>
      <Shell>{children}</Shell>
    </WorkspaceContext.Provider>
  );
}
