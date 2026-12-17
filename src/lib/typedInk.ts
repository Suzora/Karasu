/** One drawn letter of a search query: a stable id while it stays, and whether it arrived in this change. */
export interface InkGlyph {
  id: number;
  text: string;
  fresh: boolean;
}

/** The slice of `Intl.Segmenter` this file uses, which the project's ES2020 library does not declare. */
type GraphemeSegmenter = { segment(text: string): Iterable<{ segment: string }> };
const Segmenter = (Intl as unknown as { Segmenter?: new (locale: undefined, options: { granularity: "grapheme" }) => GraphemeSegmenter }).Segmenter;
const segmenter = Segmenter ? new Segmenter(undefined, { granularity: "grapheme" }) : null;

/** The text as the letters a reader sees, so an accent or an emoji with its modifier moves as one. */
export function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
}

/** The next drawn letters: those before and after the change keep their ids, the ones in between are new. */
export function inkRuns(prev: readonly InkGlyph[], next: string, nextId: () => number): InkGlyph[] {
  const letters = graphemes(next);
  let head = 0;
  while (head < prev.length && head < letters.length && prev[head].text === letters[head]) head++;
  let tail = 0;
  while (tail < prev.length - head && tail < letters.length - head && prev[prev.length - 1 - tail].text === letters[letters.length - 1 - tail]) tail++;
  const kept = (g: InkGlyph): InkGlyph => ({ ...g, fresh: false });
  const middle = letters.slice(head, letters.length - tail).map((text) => ({ id: nextId(), text, fresh: true }));
  return [...prev.slice(0, head).map(kept), ...middle, ...prev.slice(prev.length - tail).map(kept)];
}

// Scripts whose letters stand alone; joined, reordered or stacked ones would break apart as separate boxes.
const STANDALONE = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]*$/u;

/** Whether a query can be drawn letter by letter and still read exactly as the field would show it. */
export function canInkText(text: string): boolean {
  return STANDALONE.test(text);
}
