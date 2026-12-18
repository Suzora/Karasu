import { needsJapaneseFace } from "@/lib/titleLanguage";

/** A person's name already spelt by `personName`, in the Japanese face where it is native script. */
export function PersonName({ text }: { text: string | null }) {
  return text && needsJapaneseFace(text) ? <span className="font-brand-jp">{text}</span> : text;
}
