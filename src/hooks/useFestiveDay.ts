import { useEffect, useState } from "react";
import { eventOn, type EventId } from "@/lib/events";
import { useBirthday } from "@/stores/birthday";
import { useEventEffects } from "@/stores/eventEffects";

const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Today's occasion, kept current past midnight and after sleep, and whether the reader wants to see it marked. */
export function useFestiveDay(): { event: EventId | null; day: string; effects: boolean } {
  const birthday = useBirthday((s) => s.birthday);
  const effects = useEventEffects((s) => s.on);
  const [now, setNow] = useState(() => new Date());
  const day = dayOf(now);

  useEffect(() => {
    const look = () => setNow((was) => (dayOf(was) === dayOf(new Date()) ? was : new Date()));
    // A machine that slept wakes past the timer, so the window's return looks as well.
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const timer = setTimeout(look, midnight - Date.now() + 1_000);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [now]);

  return { event: eventOn(now, birthday), day, effects };
}
