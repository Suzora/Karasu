import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Feather from "@/components/Feather";
import { findCachedMedia } from "@/hooks/useCachedMedia";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { coverColours } from "@/lib/coverColours";
import { fall, type Fall } from "@/lib/feathers";
import { animate, canAnimate } from "@/lib/motion";
import { celebrateFinished, useFinished } from "@/stores/finished";
import { useNowPlaying } from "@/stores/nowPlaying";

/** What falls where a cover names no colour of its own. */
const OWN = ["var(--color-accent-400)", "var(--color-accent-500)"];

/** Feathers over the whole window when a title is finished, half gold and half in its cover's colours. */
export default function Feathers() {
  const last = useFinished((s) => s.last);
  const phone = usePhoneShell();
  const count = phone ? 6 : 12;
  const [falling, setFalling] = useState<{ run: number; colours: string[]; feathers: Fall[] } | null>(null);
  useFinishedByPlayback();

  useEffect(() => {
    if (!last || !canAnimate()) return;
    let stale = false;
    void coverColours(last.cover).then((own) => {
      if (stale) return;
      const feathers = Array.from({ length: count }, (_, i) => fall(i, count, window.innerWidth, window.innerHeight));
      setFalling({ run: last.run, colours: own.length ? own : OWN, feathers });
    });
    return () => {
      stale = true;
    };
    // The count is read when a title is finished; a window resized later must not let the feathers fall again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  if (!falling) return null;
  return <Falling key={falling.run} {...falling} onDone={() => setFalling(null)} />;
}

function Falling({ colours, feathers, onDone }: { colours: string[]; feathers: Fall[]; onDone: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useLayoutEffect(() => {
    let stale = false;
    const running = [...(layer.current?.children ?? [])].map((el, i) => {
      const { frames, duration, delay } = feathers[i];
      return animate(el, frames, { duration, delay, easing: "linear", fill: "both" });
    });
    void Promise.allSettled(running.map((a) => a?.finished)).then(() => !stale && done.current());
    return () => {
      stale = true;
      running.forEach((a) => a?.cancel());
    };
  }, [feathers]);

  return (
    <div ref={layer} aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {feathers.map(({ scale, gold }, i) => (
        <Feather
          key={i}
          scale={scale}
          className="absolute left-0 top-0 opacity-0"
          style={{ color: gold ? "var(--color-gold)" : colours[(i >> 1) % colours.length] }}
        />
      ))}
    </div>
  );
}

/** The scrobbler writes in Rust, so its last episode is read off the phase rather than off a save. */
function useFinishedByPlayback() {
  const qc = useQueryClient();
  useEffect(
    () =>
      useNowPlaying.subscribe(({ scrobble, current }, before) => {
        // Only a write seen finishing: a page that loads after it hears of the same phase, with nothing to celebrate.
        if (scrobble.phase !== "updated" || before.scrobble.phase !== "updating") return;
        if (!current?.mediaId || current.mediaId !== scrobble.mediaId) return;
        if (scrobble.episode === null || scrobble.episode !== current.totalEpisodes) return;
        celebrateFinished(findCachedMedia(qc, current.mediaId)?.entry.media.coverImage.large ?? null);
      }),
    [qc],
  );
}
