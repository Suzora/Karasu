import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { daysIn } from "@/lib/events";
import { useBirthday } from "@/stores/birthday";
import { Row } from "./shared";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/** The reader's birthday as a day and a month; half a date is kept in the fields and saved only once it is whole. */
export function BirthdayRow() {
  const { t, i18n } = useTranslation();
  const birthday = useBirthday((s) => s.birthday);
  const setBirthday = useBirthday((s) => s.setBirthday);
  const [draft, setDraft] = useState({ day: birthday?.day ?? 0, month: birthday?.month ?? 0 });
  const monthName = (m: number) => new Date(2024, m - 1, 1).toLocaleDateString(i18n.language, { month: "long" });

  const change = (day: number, month: number) => {
    const kept = { day: month ? Math.min(day, daysIn(month)) : day, month };
    setDraft(kept);
    setBirthday(kept.day && kept.month ? kept : null);
  };

  return (
    <Row label={t("settings.birthday")} hint={t("settings.birthdayHint")} action>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {birthday && (
          <Button variant="ghost" size="sm" aria-label={t("settings.birthdayRemove")} onClick={() => change(0, 0)}>
            {t("common.remove")}
          </Button>
        )}
        <Select value={draft.day} aria-label={t("settings.birthdayDay")} onChange={(e) => change(Number(e.target.value), draft.month)}>
          <option value={0}>{t("settings.birthdayDay")}</option>
          {Array.from({ length: draft.month ? daysIn(draft.month) : 31 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </Select>
        <Select value={draft.month} aria-label={t("settings.birthdayMonth")} onChange={(e) => change(draft.day, Number(e.target.value))}>
          <option value={0}>{t("settings.birthdayMonth")}</option>
          {MONTHS.map((m) => (
            <option key={m} value={m}>
              {monthName(m)}
            </option>
          ))}
        </Select>
      </div>
    </Row>
  );
}
