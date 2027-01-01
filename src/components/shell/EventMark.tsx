import { useTranslation } from "react-i18next";
import EventShape from "@/components/EventShape";
import { useFestiveDay } from "@/hooks/useFestiveDay";
import { SIGNS } from "@/lib/eventScene";

/** The day's sign in gold, sitting on the wordmark's last letter; its name shows under the pointer. */
export default function EventMark() {
  const { t } = useTranslation();
  const { event, effects } = useFestiveDay();
  if (!effects || !event) return null;
  const name = t(`events.${event}`);
  return (
    // The drag region reads its attribute off the pressed element, so the drawing inside lets the press through.
    <span data-tauri-drag-region role="img" aria-label={name} title={name} className="absolute -right-2 -top-1.5 grid size-4 rotate-12 place-items-center text-gold">
      <EventShape shape={SIGNS[event]} size={14} className="pointer-events-none" />
    </span>
  );
}
