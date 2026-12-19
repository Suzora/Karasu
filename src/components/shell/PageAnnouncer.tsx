import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

/** Says the heading of the page just opened, since a press on the sidebar keeps the focus and the page changes silently. */
export default function PageAnnouncer() {
  const { pathname } = useLocation();
  const [name, setName] = useState("");
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const read = () => {
      const heading = document.querySelector("#main h1")?.textContent?.trim();
      if (heading) setName(heading);
      return !!heading;
    };
    setName("");
    // A page may wait for its chunk or its data before it has a heading, so the first one to appear is the one said.
    const watch = new MutationObserver(() => {
      if (read()) watch.disconnect();
    });
    if (!read()) watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [pathname]);

  return (
    <div role="status" aria-live="polite" className="sr-only">
      {name}
    </div>
  );
}
