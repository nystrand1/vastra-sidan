const HOUR = 60 * 60 * 1000;

/**
 * Counts events per key (an email, an IP address) in fixed one-hour windows. In memory, so it
 * resets on restart; that is fine on the single production box.
 */
export const createHourlyCounter = (max: number) => {
  const windows = new Map<string, { count: number; resetAt: number }>();

  const current = (key: string, now: number) => {
    const window = windows.get(key);
    return window && window.resetAt > now ? window : undefined;
  };

  const pruneExpired = (now: number) => {
    for (const [key, window] of windows) {
      if (window.resetAt <= now) windows.delete(key);
    }
  };

  return {
    isOver: (key: string) => (current(key, Date.now())?.count ?? 0) >= max,
    add: (key: string) => {
      const now = Date.now();
      const window = current(key, now);
      if (window) {
        window.count += 1;
        return;
      }
      if (windows.size >= 10_000) pruneExpired(now);
      windows.set(key, { count: 1, resetAt: now + HOUR });
    },
    clear: () => windows.clear()
  };
};
