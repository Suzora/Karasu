import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // `transition-surface`, not `transition-colors`: animating `color` holds the old value across a theme swap.
  "relative press coarse:hit-area inline-flex items-center justify-center gap-2 rounded-control text-center text-sm font-medium transition-surface disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-accent-500",
  {
    variants: {
      variant: {
        // The accent as a tint, as the status and +1 carry theirs, so a page's main action leads without shouting.
        default: "border tint-fill tint-accent text-ink-100",
        secondary: "bg-surface-800 text-ink-100 hover:bg-surface-700",
        outline:
          "border border-surface-700 text-ink-300 hover:bg-surface-850 hover:text-ink-100",
        ghost: "text-ink-300 hover:bg-surface-850 hover:text-ink-100",
        /** An action repeated on every row: neutral at rest, the accent only under the pointer or the focus. */
        row: "border border-surface-700 text-ink-300 hover:border-accent-500/55 hover:bg-accent-500/14 hover:text-accent-400 focus-visible:text-accent-400",
        // `text-surface-950` rather than white: it inverts with the theme and keeps contrast where white ink fails.
        danger: "bg-danger text-surface-950 hover:opacity-90",
        /** Destructive but not the primary action — bulk Remove, reset rows. */
        dangerGhost: "text-danger hover:bg-danger/10",
        /** Material's text button: a link-like action, the accent's text shade on a pill with a state layer. */
        text: "rounded-full text-ui text-accent-400 hover:bg-accent-400/10",
      },
      // A minimum, not a height: a label in a long language can take two lines on a narrow phone.
      size: {
        default: "min-h-9 px-4 py-1",
        /** 2.125rem — the design's toolbar control height. */
        control: "min-h-8.5 px-3 py-1",
        sm: "min-h-8 px-3 py-1 text-xs",
        icon: "h-9 w-9",
        iconControl: "h-8.5 w-8.5",
        /** The text button's own size, as compact as the link it replaces. */
        text: "min-h-8 px-3 py-1",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** A Button's look for an element that is not a button, above all a router `Link`: one control, one Tab stop. */
export function buttonClass(
  variant: VariantProps<typeof buttonVariants>["variant"] = "default",
  size: VariantProps<typeof buttonVariants>["size"] = "default",
): string {
  return buttonVariants({ variant, size });
}

interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = "Button";
