import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Ban, Ellipsis, ExternalLink, Flag, UserRoundCheck } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, MenuItem, MenuPanel, MenuSeparator } from "@/components/ui/menu";
import { MenuRow, MenuRowSeparator } from "@/components/ui/menu-row";
import { Modal } from "@/components/ui/modal";
import { Presence, PresenceIf } from "@/components/ui/presence";
import { Sheet } from "@/components/ui/sheet";
import { UserLockup } from "@/components/ui/user-lockup";
import { afterBackSettles } from "@/hooks/useBackClose";
import { useBlocking, type Person } from "@/hooks/useBlocking";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { renderPlain } from "@/lib/anilistMarkdown";
import { userUrl } from "@/lib/anilistUrl";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";

export type PostKind = "post" | "reply" | "comment" | "thread" | "review" | "profile";

interface Author extends Person {
  avatar?: { medium?: string | null } | null;
}

interface Subject {
  who: Author;
  kind: PostKind;
  /** The page on AniList that carries its report button; empty means only the author's profile is known. */
  url: string;
  /** The post's markdown, shown as one plain line under the title. */
  excerpt?: string | null;
}

function reportLabel(kind: PostKind, t: TFunction): string {
  switch (kind) {
    case "post":
      return t("social.reportPost");
    case "reply":
      return t("social.reportReply");
    case "comment":
      return t("social.reportComment");
    case "thread":
      return t("social.reportThread");
    case "review":
      return t("social.reportReview");
    case "profile":
      return t("social.reportProfile");
  }
}

const plainLine = (excerpt: string | null | undefined) => renderPlain(excerpt ?? "", 80);

/** The way to a post's own page on AniList, for the posts that have no menu: the viewer's, and a deleted account's. */
export function SiteLink({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <IconButton
      size="xs"
      onClick={() => void openUrl(url)}
      aria-label={t("social.openOnAniList")}
      title={t("social.openOnAniList")}
      className="-m-1.5"
    >
      <ExternalLink className="size-3.5" />
    </IconButton>
  );
}

/** The three dots on someone else's post or profile: report it, block them, open it on AniList; none on one's own. */
export function PostMenu(subject: Subject) {
  const { who, kind } = subject;
  const url = subject.url || userUrl(who.name);
  const { t } = useTranslation();
  const phone = usePhoneShell();
  const own = useAuth((s) => s.viewer?.id === who.id);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<"report" | "block" | null>(null);
  const next = useRef<"report" | "block" | null>(null);
  const chose = useRef(false);

  // Once the menu has closed, so its history entry unwinds before the window's is pushed.
  useEffect(() => {
    const to = next.current;
    if (open || !to) return;
    next.current = null;
    afterBackSettles(() => {
      // The dialog hands focus back to whatever held it, which must not be a row of the menu just gone.
      trigger.current?.focus();
      setDialog(to);
    });
  }, [open]);

  if (own) return null;

  const close = () => setOpen(false);
  const choose = (to: "report" | "block") => () => {
    next.current = to;
    chose.current = true;
    close();
  };
  const view = () => {
    close();
    void openUrl(url);
  };
  const label = t("social.moreActions");
  const button = {
    ref: trigger,
    onClick: () => {
      chose.current = false;
      setOpen((was) => !was);
    },
    "aria-label": label,
    title: label,
    "aria-haspopup": phone ? ("dialog" as const) : ("menu" as const),
    "aria-expanded": open,
  };
  const report = reportLabel(kind, t);
  const block = t("social.blockPerson", { name: who.name });
  // A profile's header links to AniList already.
  const linked = kind !== "profile";

  return (
    <>
      {kind === "profile" ? (
        <Button variant="outline" size="iconControl" {...button}>
          <Ellipsis className="size-4" />
        </Button>
      ) : (
        <IconButton size="xs" className="-m-1.5" {...button}>
          <Ellipsis className="size-4" />
        </IconButton>
      )}
      {phone ? (
        <Sheet open={open} onClose={close} label={label} className="p-2">
          <SheetHead {...subject} />
          <MenuRow size="touch" icon={Flag} onClick={choose("report")}>
            {report}
          </MenuRow>
          <MenuRow size="touch" icon={Ban} onClick={choose("block")}>
            {block}
          </MenuRow>
          {linked && (
            <>
              <MenuRowSeparator />
              <MenuRow size="touch" icon={ExternalLink} onClick={view}>
                {t("social.openOnAniList")}
              </MenuRow>
            </>
          )}
        </Sheet>
      ) : (
        <PresenceIf when={open}>
          {(leaving) => (
            <Menu open={!leaving} onClose={close}>
              {trigger.current && (
                <MenuPanel anchor={trigger.current} label={label} align="end" finalFocus={() => (chose.current ? false : trigger.current)}>
                  <MenuItem icon={Flag} onSelect={choose("report")}>
                    {report}
                  </MenuItem>
                  <MenuItem icon={Ban} onSelect={choose("block")}>
                    {block}
                  </MenuItem>
                  {linked && (
                    <>
                      <MenuSeparator />
                      <MenuItem icon={ExternalLink} onSelect={view}>
                        {t("social.openOnAniList")}
                      </MenuItem>
                    </>
                  )}
                </MenuPanel>
              )}
            </Menu>
          )}
        </PresenceIf>
      )}
      <Presence value={dialog}>
        {(shown, leaving) =>
          shown === "report" ? (
            <ReportDialog {...subject} url={url} leaving={leaving} onClose={() => setDialog(null)} />
          ) : (
            <BlockDialog who={who} leaving={leaving} onClose={() => setDialog(null)} />
          )
        }
      </Presence>
    </>
  );
}

/** Whose post the sheet is about; its own part, so a feed reads no excerpt until a sheet is open. */
function SheetHead({ who, excerpt }: Subject) {
  const line = plainLine(excerpt);
  return (
    <div className="px-2.5 pb-2 pt-1">
      <UserLockup
        name={who.name}
        src={who.avatar?.medium}
        size="sm"
        nameClassName="text-sm"
        sub={line && <span className="block truncate text-xs text-ink-500">{line}</span>}
      />
    </div>
  );
}

/** Says who decides on a report before it opens the page that takes it, since Karasu cannot send one itself. */
export function ReportDialog({ who, kind, url, excerpt, leaving, onClose }: Subject & { leaving?: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { block } = useBlocking();
  const [alsoBlock, setAlsoBlock] = useState(false);
  const line = plainLine(excerpt);
  const send = () => {
    void openUrl(url);
    onClose();
    if (alsoBlock) block(who);
  };
  return (
    <Modal
      size="sm"
      leaving={leaving}
      title={reportLabel(kind, t)}
      description={line ? `${who.name}: ${line}` : who.name}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" size="control" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button size="control" onClick={send}>
            {t("social.reportOnAniList")} <ExternalLink className="size-3.5" />
          </Button>
        </>
      }
    >
      <p className="text-ui leading-relaxed text-ink-300">{t("social.reportNote")}</p>
      <label className="mt-4 flex min-h-9 cursor-pointer items-center gap-2.5 rounded-control bg-surface-850 px-3 py-2 text-ui text-ink-300 coarse:min-h-11">
        <input
          type="checkbox"
          checked={alsoBlock}
          onChange={(e) => setAlsoBlock(e.target.checked)}
          className="size-4 shrink-0 accent-accent-500"
        />
        <span className="min-w-0 break-words">{t("social.reportAlsoBlock", { name: who.name })}</span>
      </label>
    </Modal>
  );
}

/** Asks before blocking and says what goes and where it holds; AniList's own block is a link, since its API has none. */
export function BlockDialog({ who, leaving, onClose }: { who: Person; leaving?: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { block } = useBlocking();
  return (
    <Modal
      size="sm"
      leaving={leaving}
      title={t("social.blockTitle", { name: who.name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" size="control" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            size="control"
            onClick={() => {
              onClose();
              block(who);
            }}
          >
            {t("social.block")}
          </Button>
        </>
      }
    >
      <p className="text-ui leading-relaxed text-ink-300">{t("social.blockNote", { name: who.name })}</p>
      <SiteTextLink url={userUrl(who.name)} className="mt-3">
        {t("social.blockOnAniListToo")}
      </SiteTextLink>
    </Modal>
  );
}

/** A worded link that leaves for AniList, for the parts of blocking only the website can do. */
export function SiteTextLink({ url, className, children }: { url: string; className?: string; children: string }) {
  return (
    <button
      type="button"
      onClick={() => void openUrl(url)}
      className={cn("relative flex items-center gap-1 text-xs text-accent-400 coarse:hit-area hover:underline", className)}
    >
      {children} <ExternalLink aria-hidden className="size-3.5" />
    </button>
  );
}

/** The page of someone blocked here, or of a post of theirs: who it is, and the way back. */
export function BlockedNotice({ who }: { who: Person }) {
  const { t } = useTranslation();
  const { unblock } = useBlocking();
  return (
    <EmptyState
      icon={Ban}
      title={t("social.blocked", { name: who.name })}
      hint={t("social.blockedHere")}
      actions={
        <Button variant="secondary" size="sm" onClick={() => unblock(who)}>
          <UserRoundCheck className="size-3.5" /> {t("social.unblock")}
        </Button>
      }
    />
  );
}

/** What stands where a blocked person's words stood in a conversation, since others may have answered them. */
export function HiddenLine({ kind, onShow }: { kind: "reply" | "comment" | "thread"; onShow: () => void }) {
  const { t } = useTranslation();
  const text = kind === "reply" ? t("social.hiddenReply") : kind === "comment" ? t("social.hiddenComment") : t("social.hiddenThread");
  return (
    <p className="flex items-center gap-2 text-xs text-ink-600">
      <Ban aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      <button type="button" onClick={onShow} className="relative shrink-0 text-accent-400 coarse:hit-area hover:underline">
        {t("social.showHidden")}
      </button>
    </p>
  );
}
