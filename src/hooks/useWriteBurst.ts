import { useEffect, useRef, useState } from "react";
import { isStep, writeBurst } from "@/lib/writeBurst";

/** An editor's writer: a step waits for the pause, anything else goes out at once with the steps before it. */
export function useWriteBurst<T extends object>(send: (patch: T) => void): (patch: T) => void {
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
  return (patch) => (isStep(patch) ? burst.later(patch) : burst.now(patch));
}
