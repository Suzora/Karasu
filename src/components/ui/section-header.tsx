import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** The heading every Overview section wears; `meta` is the quiet one-line justification a section sometimes owes. */
export function SectionHeader({
  icon: Icon,
  title,
  meta,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  meta?: string;
  /** A link at the far end, such as the way to everything a section only samples. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <Icon className="size-4 shrink-0 text-accent-400" />
      {/* The title keeps its width and the meta gives way first; too narrow to read, it wraps onto the clipped second line. */}
      <div className="flex max-h-one-line min-w-0 flex-1 flex-wrap items-center gap-x-2.5 overflow-hidden text-base">
        <h2 className="max-w-full shrink-0 truncate text-base text-ink-100">
          {title}
        </h2>
        {meta && (
          <span className="min-w-0 max-w-max grow basis-16 truncate rounded-full bg-surface-850 px-2 label-text text-ink-500">
            {meta}
          </span>
        )}
      </div>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}
