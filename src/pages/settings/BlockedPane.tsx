import { useTranslation } from "react-i18next";
import { UserRoundCheck } from "lucide-react";
import { SiteTextLink } from "@/components/social/PostMenu";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/user-lockup";
import { useBlocking } from "@/hooks/useBlocking";
import { ANILIST_BLOCKS_URL } from "@/lib/anilistUrl";
import { useBlockedUsers } from "@/stores/blockedUsers";

const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: "base" });

/** The people blocked on this device; always there, so whoever looks for it finds it before the first block. */
export function BlockedSection() {
  const { t } = useTranslation();
  const users = useBlockedUsers((s) => s.users);
  const { unblock } = useBlocking();
  const rows = [...users].sort((a, b) => NAME_ORDER.compare(a.name, b.name));

  return (
    <Card>
      <CardTitle>{t("settings.blockedPeople")}</CardTitle>
      <p className="mt-2 text-xs text-ink-500">{t("settings.blockedPeopleHint")}</p>
      {rows.length === 0 ? (
        <p className="mt-3 text-ui text-ink-300">{t("settings.blockedPeopleNone")}</p>
      ) : (
        <ul className="mt-3">
          {rows.map((u) => (
            <li key={u.id} className="flex items-center gap-3 border-t border-hair py-2.5 first:border-t-0">
              <Avatar name={u.name} />
              <span className="min-w-0 flex-1 truncate text-sm text-ink-100">{u.name}</span>
              <Button variant="outline" size="sm" onClick={() => unblock(u)} aria-label={t("settings.unblockPerson", { name: u.name })}>
                <UserRoundCheck className="size-3.5" /> {t("settings.unblockShort")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <SiteTextLink url={ANILIST_BLOCKS_URL} className="mt-3">
        {t("settings.blockedPeopleOnAniList")}
      </SiteTextLink>
    </Card>
  );
}
