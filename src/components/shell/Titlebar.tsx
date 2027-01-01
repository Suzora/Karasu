import { useEffect, useRef, useState, type PointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "react-i18next";
import { Minus, Square, X } from "lucide-react";
import { isAndroid, usePlatform } from "@/stores/platform";
import AccountButton from "@/components/shell/AccountButton";
import Bell from "@/components/shell/Bell";
import EventMark from "@/components/shell/EventMark";
import DetectionPill from "@/components/shell/DetectionPill";
import KarasuMark from "@/components/KarasuMark";
import { appVersion, isTauri } from "@/api/anilist";
import { cn } from "@/lib/utils";

// In a plain browser (vite dev without the Tauri shell) there is no window API
const appWindow =
  "__TAURI_INTERNALS__" in window ? getCurrentWindow() : null;

// `focus-inset`, since a ring drawn outward from the window's own edge falls outside the window.
const controlClass = "grid h-full w-12 place-items-center text-ink-500 transition-surface focus-inset";

/** Whether `:hover` can be believed: a window hidden under the pointer gets no leave event and returns still hovered. */
function useTrueHover() {
  const [believed, setBelieved] = useState(true);
  const last = useRef("");
  useEffect(() => {
    const doubt = () => setBelieved(false);
    window.addEventListener("blur", doubt);
    return () => window.removeEventListener("blur", doubt);
  }, []);
  const moved = (e: PointerEvent) => {
    const at = `${e.clientX},${e.clientY}`;
    // WebKitGTK repeats the last move when the window returns, so only a move to another place counts.
    if (at !== last.current) setBelieved(true);
    last.current = at;
  };
  return [believed, moved] as const;
}

export default function Titlebar() {
  const android = isAndroid(usePlatform((s) => s.info));
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null>(null);
  const [hovers, pointerMoved] = useTrueHover();
  const control = cn(controlClass, hovers && "hover:bg-surface-850 hover:text-ink-100");

  useEffect(() => {
    if (isTauri) appVersion().then(setVersion).catch(() => {});
  }, []);

  return (
    <header
      data-tauri-drag-region
      className="relative z-5 flex h-9 shrink-0 items-center justify-between border-b border-hair bg-surface-950"
    >
      <div data-tauri-drag-region className="flex items-center gap-2.25 pl-3.25">
        <KarasuMark className="size-5" />
        <span data-tauri-drag-region className="relative font-brand text-xs font-semibold tracking-wordmark text-ink-300">
          KARASU
          <EventMark />
        </span>
        {version && (
          <>
            {/* The divider is what makes the version read as metadata rather than as part of the wordmark. */}
            <span className="h-3 w-px bg-surface-800" />
            <span className="font-brand text-2xs tabular-nums text-ink-600">
              {version}
            </span>
          </>
        )}
      </div>

      <DetectionPill />

      <div className="flex h-full items-center">
        <Bell />
        <AccountButton />
        {/* Min/max/close are desktop furniture: Android has no window to minimise and no tray to close to. */}
        {!android && (
          <div className="flex h-full" onPointerMove={pointerMoved}>
            <button
              onClick={() => appWindow?.minimize()}
              className={control}
              aria-label={t("window.minimize")}
            >
              <Minus className="size-3.5" />
            </button>
            <button
              onClick={() => appWindow?.toggleMaximize()}
              className={control}
              aria-label={t("window.maximize")}
            >
              <Square className="size-3" />
            </button>
            {/* Keep `close()`, never `hide()`: Rust's CloseRequested handler decides between hiding to the tray and quitting. */}
            <button
              onClick={() => appWindow?.close()}
              className={cn(controlClass, hovers && "hover:bg-window-close hover:text-window-close-ink")}
              aria-label={t("window.closeToTray")}
            >
              <X className="size-4" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
