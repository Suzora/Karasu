import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";

/** A list that has not answered: still on its way while `error` is null, otherwise why it failed and how to ask again. */
export interface MissingList {
  error: unknown;
  retry: () => unknown;
}

/** Stands where a missing list's titles would, so nothing claims the list is empty. */
export function ListMissing({ missing }: { missing: MissingList }) {
  const { t } = useTranslation();
  if (missing.error == null) return <Shimmer className="mt-3 h-32 w-full rounded-panel" />;
  return <ErrorState inline error={missing.error} onRetry={missing.retry} title={(reason) => t("list.loadError", { message: reason })} className="mt-3" />;
}
