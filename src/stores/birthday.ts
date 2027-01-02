import { create } from "zustand";
import { parseBirthday, type Birthday } from "@/lib/events";

const STORAGE_KEY = "karasu-birthday";

function stored(): Birthday | null {
  try {
    return parseBirthday(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

interface BirthdayState {
  birthday: Birthday | null;
  setBirthday: (birthday: Birthday | null) => void;
}

/** The reader's own day and month, without a year; kept on this device alone and sent to nobody. */
export const useBirthday = create<BirthdayState>((set) => ({
  birthday: stored(),
  setBirthday: (birthday) => {
    set({ birthday });
    try {
      if (birthday) localStorage.setItem(STORAGE_KEY, `${birthday.month}-${birthday.day}`);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // A storage that refuses keeps the day for this session alone.
    }
  },
}));
