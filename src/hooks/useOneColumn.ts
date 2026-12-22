import { useSyncExternalStore } from "react";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { fitsSideColumn } from "@/lib/detailLayout";

const page = () => document.getElementById("main");

function subscribe(onChange: () => void): () => void {
  const el = page();
  if (!el) return () => {};
  const observer = new ResizeObserver(onChange);
  observer.observe(el);
  return () => observer.disconnect();
}

/** The outer width, since the inner one changes with the scrollbar and so with the very columns it would decide. */
function snapshot(): boolean {
  return !fitsSideColumn(page()?.offsetWidth ?? 0);
}

/** Whether a title's page takes the phone's one column: on the phone shell, and where the page itself is too narrow. */
export function useOneColumn(): boolean {
  const narrow = useSyncExternalStore(subscribe, snapshot, () => false);
  return usePhoneShell() || narrow;
}
