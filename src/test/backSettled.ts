import { act } from "@testing-library/react";
import { afterBackSettles } from "@/hooks/useBackClose";

/** Until no overlay entry is open or unwinding, so a test starts on a page entry and never behind an earlier close. */
export const backSettled = () => act(() => new Promise<void>((resolve) => afterBackSettles(resolve)));
