import { createContext, useContext } from "react";
import { toast } from "sonner";
import type { Boot } from "@/lib/sociola/api";

export type WorkspaceValue = {
  boot: Boot;
  reload: () => Promise<void>;
  chooseOrg: (id: string | null) => void;
};

export const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Open a workspace first.");
  return value;
}

export async function run<T extends { ok: boolean; error?: string; warnings?: string[] }>(
  task: () => Promise<T>,
  reload: () => Promise<void>,
) {
  try {
    const result = await task();
    if (!result.ok) {
      toast.error(result.error || "That did not work.");
      return result;
    }
    result.warnings?.forEach((item) => toast(item));
    await reload();
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "That did not work.";
    toast.error(message);
    return { ok: false as const, error: message };
  }
}
