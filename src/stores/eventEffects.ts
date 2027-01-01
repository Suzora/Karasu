import { create } from "zustand";

const STORAGE_KEY = "karasu-event-effects";

function stored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

interface EventEffectsState {
  on: boolean;
  setOn: (on: boolean) => void;
}

/** Whether a festive day is marked with its scene and its sign; the greetings do not ask. */
export const useEventEffects = create<EventEffectsState>((set) => ({
  on: stored(),
  setOn: (on) => {
    set({ on });
    try {
      localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      // A storage that refuses keeps the choice for this session alone.
    }
  },
}));
