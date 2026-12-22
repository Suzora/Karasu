import { useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { PresenceIf } from "@/components/ui/presence";
import ConfirmDialog from "./ConfirmDialog";

/** A dialog around text only it holds: while some is written, every way out asks first, and none is open during the save. */
export function DraftModal({
  written,
  saving,
  action,
  aside,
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
  /** Before Cancel in the footer. */
  aside?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const close = () => {
    if (!written) return onClose();
    setAsking(true);
    return false;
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
            {aside}
            <Button variant="ghost" size="sm" onClick={close} disabled={saving}>
              {t("common.cancel")}
            </Button>
            {action}
          </>
        }
      >
        {children}
      </Modal>
      <PresenceIf when={asking && !leaving}>
        {(confirmLeaving) => (
          <ConfirmDialog
            leaving={confirmLeaving}
            title={t("confirm.discardDraft")}
            note={t("confirm.discardDraftNote")}
            confirmLabel={t("confirm.discard")}
            onConfirm={() => {
              setAsking(false);
              onClose();
            }}
            onCancel={() => setAsking(false)}
          />
        )}
      </PresenceIf>
    </>
  );
}
