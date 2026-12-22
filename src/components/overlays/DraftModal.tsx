import { useState, type ComponentProps, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { PresenceIf } from "@/components/ui/presence";
import { afterBackSettles } from "@/hooks/useBackClose";
import { cn } from "@/lib/utils";
import ConfirmDialog from "./ConfirmDialog";

/** A dialog around text only it holds: while some is written, every way out asks first, and none is open during the save. */
export function DraftModal({
  written,
  saving,
  action,
  link,
  onClose,
  leaving = false,
  children,
  ...modal
}: Omit<ComponentProps<typeof Modal>, "footer" | "dismissable" | "onClose"> & {
  /** The text differs from what the dialog opened with. */
  written: boolean;
  saving: boolean;
  /** The button that sends the text; Cancel stands before it. */
  action: ReactNode;
  /** A page to go to instead, before Cancel in the footer; it is a way out like the others. */
  link?: { to: string; label: string };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  /** The question on screen, with the page to go to once the text may be discarded. */
  const [asking, setAsking] = useState<{ to?: string } | null>(null);
  const close = () => {
    if (!written) return onClose();
    setAsking({});
    return false;
  };
  const discard = () => {
    const to = asking?.to;
    setAsking(null);
    onClose();
    // Once both dialogs have given their history entries back, or the page would open on top of them.
    if (to) afterBackSettles(() => navigate(to));
  };
  return (
    <>
      <Modal
        {...modal}
        onClose={close}
        leaving={leaving}
        dismissable={!saving}
        footer={
          <>
            {link && (
              <Link
                to={link.to}
                aria-disabled={saving || undefined}
                className={cn("mr-auto text-xs text-accent-400", saving ? "cursor-default opacity-50" : "hover:underline")}
                onClick={(e) => {
                  if (!written && !saving) return;
                  e.preventDefault();
                  if (!saving) setAsking({ to: link.to });
                }}
              >
                {link.label}
              </Link>
            )}
            <Button variant="ghost" size="sm" onClick={close} disabled={saving}>
              {t("common.cancel")}
            </Button>
            {action}
          </>
        }
      >
        {children}
      </Modal>
      <PresenceIf when={asking !== null && !leaving}>
        {(confirmLeaving) => (
          <ConfirmDialog
            leaving={confirmLeaving}
            title={t("confirm.discardDraft")}
            note={t("confirm.discardDraftNote")}
            confirmLabel={t("confirm.discard")}
            onConfirm={discard}
            onCancel={() => setAsking(null)}
          />
        )}
      </PresenceIf>
    </>
  );
}
