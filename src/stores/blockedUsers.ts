import { create } from "zustand";
import { isTauri, listBlockedUsers, setBlockedUser, type BlockedUser } from "@/api/anilist";

interface BlockedUsersState {
  /** With the name each had when blocked, in the order Rust lists them and then blocking order. */
  users: BlockedUser[];
  /** The same ids as a set, for the check every list of people's posts makes. */
  ids: ReadonlySet<number>;
  init: () => Promise<void>;
  /** Rejects when the change was not saved, with the list already put back. */
  setBlocked: (id: number, name: string, blocked: boolean) => Promise<void>;
}

const idsOf = (users: BlockedUser[]): ReadonlySet<number> => new Set(users.map((u) => u.id));

/** The people whose content Karasu hides; a device setting, so it survives an account change and AniList never hears of it. */
export const useBlockedUsers = create<BlockedUsersState>((set, get) => ({
  users: [],
  ids: new Set(),

  init: async () => {
    if (!isTauri) return;
    try {
      const users = await listBlockedUsers();
      set({ users, ids: idsOf(users) });
    } catch {
      // The command itself cannot fail, so this is a bridge that never answered, and nothing else on screen works either.
    }
  },

  /** Paints, then persists, and undoes only this person's change if persisting fails. */
  setBlocked: async (id, name, blocked) => {
    const without = (list: BlockedUser[]) => list.filter((u) => u.id !== id);
    const before = get().users.find((u) => u.id === id) ?? null;
    const next = blocked ? [...without(get().users), { id, name }] : without(get().users);
    set({ users: next, ids: idsOf(next) });
    if (!isTauri) return;
    try {
      await setBlockedUser(id, name, blocked);
    } catch (e) {
      const undone = before ? [...without(get().users), before] : without(get().users);
      set({ users: undone, ids: idsOf(undone) });
      throw e;
    }
  },
}));
