/** Whether a list shows the same titles in another order, which is a sort; a title more or less is another list. */
export function reordered(before: readonly number[], after: readonly number[]): boolean {
  if (before === after || before.length !== after.length || before.length < 2) return false;
  if (before.every((id, i) => id === after[i])) return false;
  const known = new Set(before);
  return after.every((id) => known.has(id));
}
