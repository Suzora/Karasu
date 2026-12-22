import { useEffect, useRef, useState } from "react";
import { isStep, writeBurst } from "@/lib/writeBurst";

export interface BurstWriter<T extends object> {
  /** A step waits for the pause, anything else goes out at once with the steps before it. */
  write: (patch: T) => void;
  /** The steps still waiting, for an editor that must not lose them to an older entry. */
  pending: () => T | null;
  /** Ends the writer for an entry being removed: nothing waiting and nothing later is sent. */
  drop: () => void;
}

/** An editor's writer, which sends what is waiting when the editor or the whole app goes away. */
export function useWriteBurst<T extends object>(send: (patch: T) => void): BurstWriter<T> {
  const latest = useRef(send);
  latest.current = send;
  const [burst] = useState(() => writeBurst<T>((patch) => latest.current(patch)));
  useEffect(() => {
    // Android may kill a backgrounded app without unmounting anything, so hiding counts as leaving.
    const hidden = () => document.visibilityState === "hidden" && burst.flush();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      burst.flush();
    };
  }, [burst]);
  return {
    write: (patch) => (isStep(patch) ? burst.later(patch) : burst.now(patch)),
    pending: burst.pending,
    drop: burst.drop,
  };
}
