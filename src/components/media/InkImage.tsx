import { useState, type CSSProperties, type ImgHTMLAttributes } from "react";
import { isDrawn, markDrawn } from "@/lib/coverInk";
import { landingWait } from "@/lib/deal";
import { cn } from "@/lib/utils";

/** A cover that soaks in from its middle the first time it loads; a broken URL fails visibly, not transparently. */
export function InkImage({ src, className, style, onLoad, onError, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // The picture the arrival belongs to; a changed `src` on a kept node starts its own.
  const [shown, setShown] = useState(() => ({ src, ready: isDrawn(src), ink: false, wait: 0 }));
  if (shown.src !== src) setShown({ src, ready: isDrawn(src), ink: false, wait: 0 });
  return (
    <img
      alt=""
      loading="lazy"
      {...rest}
      src={src}
      onLoad={(e) => {
        if (!shown.ready) setShown({ src, ready: true, ink: true, wait: landingWait(e.currentTarget) });
        markDrawn(src);
        onLoad?.(e);
      }}
      onError={(e) => {
        setShown({ src, ready: true, ink: false, wait: 0 });
        onError?.(e);
      }}
      // A dealt card lands empty first, and only then does the picture soak in.
      style={shown.wait > 0 ? ({ ...style, "--ink-delay": `${shown.wait}ms` } as CSSProperties) : style}
      className={cn(className, !shown.ready && "opacity-0", shown.ink && "animate-ink-in")}
    />
  );
}
