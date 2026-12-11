/** Runs `work` for every item, at most `limit` at a time. `work` handles its own errors. */
export const inParallel = async <T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>
): Promise<void> => {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      await work(items[next++]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
};
