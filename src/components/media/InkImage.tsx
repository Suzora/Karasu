import { useState, type ImgHTMLAttributes } from "react";
import { isDrawn, markDrawn } from "@/lib/coverInk";
import { cn } from "@/lib/utils";

/** A cover that soaks in from its middle the first time it loads; a broken URL fails visibly, not transparently. */
export function InkImage({ src, className, onLoad, onError, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  // The picture the arrival belongs to; a changed `src` on a kept node starts its own.
  const [shown, setShown] = useState(() => ({ src, ready: isDrawn(src), ink: false }));
  if (shown.src !== src) setShown({ src, ready: isDrawn(src), ink: false });
  return (
    <img
      alt=""
      loading="lazy"
      {...rest}
      src={src}
      onLoad={(e) => {
        if (!shown.ready) setShown({ src, ready: true, ink: true });
        markDrawn(src);
        onLoad?.(e);
      }}
      onError={(e) => {
        setShown({ src, ready: true, ink: false });
        onError?.(e);
      }}
      className={cn(className, !shown.ready && "opacity-0", shown.ink && "animate-ink-in")}
    />
  );
}
