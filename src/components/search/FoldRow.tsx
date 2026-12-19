import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** A filter row whose control folds out under it: its name, what it is set to, and a tint while it narrows anything. */
export function FoldRow({ label, value, on, children }: { label: string; value: string; on: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-10 w-full items-center gap-1.5 whitespace-nowrap rounded-full px-4 transition-surface hover:bg-surface-850 focus-visible:outline-2 focus-visible:outline-accent-500",
          on && "bg-accent-500/10 surface-outline",
        )}
      >
        <span className="min-w-0 flex-1 truncate text-left text-sm text-ink-300">{label}</span>
        <span className={cn("truncate text-xs tabular-nums", on ? "text-ink-300" : "text-ink-600")}>{value}</span>
        <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 text-ink-600", open && "rotate-180")} />
      </button>
      <div id={id} hidden={!open} className="px-4 pb-2 pt-1">
        {open && children}
      </div>
    </div>
  );
}
