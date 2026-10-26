import { useEffect, useRef } from "react";
import { authEnabled, signOut } from "./client";
import { useCurrentUserState } from "./use-current-user";

const IDLE_MS = 20 * 60 * 1000;
const STAMP_KEY = "socialynx-last-active";

export function clearIdleStamp() {
  try {
    sessionStorage.removeItem(STAMP_KEY);
  } catch {
    /* storage unavailable */
  }
}

function readStamp() {
  try {
    const value = Number(sessionStorage.getItem(STAMP_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeStamp(time: number) {
  try {
    sessionStorage.setItem(STAMP_KEY, String(time));
  } catch {
    /* storage unavailable */
  }
}

export function IdleSignOut() {
  const { user, isPending } = useCurrentUserState();
  const leaving = useRef(false);

  useEffect(() => {
    if (!authEnabled || isPending || !user || user.isDevFallback) return;

    const leave = () => {
      if (leaving.current) return;
      leaving.current = true;
      clearIdleStamp();
      void signOut("/login").catch(() => {
        leaving.current = false;
      });
    };

    const now = Date.now();
    const stored = readStamp();
    if (stored && now - stored >= IDLE_MS) {
      leave();
      return;
    }
    if (!stored) writeStamp(now);

    let lastWrite = stored || now;
    const note = () => {
      const time = Date.now();
      if (time - lastWrite < 15_000) return;
      lastWrite = time;
      writeStamp(time);
    };

    const events = ["pointerdown", "keydown", "scroll", "touchstart", "wheel"] as const;
    for (const name of events) window.addEventListener(name, note, { passive: true });

    const timer = window.setInterval(() => {
      const stamp = readStamp();
      if (stamp && Date.now() - stamp >= IDLE_MS) leave();
    }, 15_000);

    return () => {
      window.clearInterval(timer);
      for (const name of events) window.removeEventListener(name, note);
    };
  }, [isPending, user]);

  return null;
}
