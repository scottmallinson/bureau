/**
 * Orders two ISO times by the moment they name, so offsets and fractions do not
 * change the order. Items without a time sort last.
 */
export function compareTimes(a: string | undefined, b: string | undefined): number {
  const at = (stamp: string | undefined) => (stamp ? Date.parse(stamp) : Number.POSITIVE_INFINITY);
  const x = at(a);
  const y = at(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
