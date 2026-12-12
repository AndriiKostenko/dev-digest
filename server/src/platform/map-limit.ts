/**
 * Map `items` with `fn`, running at most `limit` calls at a time. Results keep
 * the input order. For bounded filesystem fan-out (one `await` per file in a
 * loop is slow on large clones; unbounded `Promise.all` can hit EMFILE).
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return results;
}
