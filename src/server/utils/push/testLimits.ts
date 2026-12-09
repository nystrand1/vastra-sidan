const WINDOW_MS = 10 * 60 * 1000;
const MAX_TESTS = 3;

/** When each device's recent test pushes were sent. In memory, like the email limits. */
const sent = new Map<string, number[]>();

/** Records a test push for the device and returns true, or false when it has had 3 in 10 minutes. */
export const takeTestPush = (deviceId: string, now = new Date()): boolean => {
  const time = now.getTime();
  const recent = (sent.get(deviceId) ?? []).filter((t) => t > time - WINDOW_MS);
  if (recent.length >= MAX_TESTS) {
    sent.set(deviceId, recent);
    return false;
  }
  if (sent.size >= 10_000) {
    for (const [id, times] of sent) {
      if (times.every((t) => t <= time - WINDOW_MS)) sent.delete(id);
    }
  }
  sent.set(deviceId, [...recent, time]);
  return true;
};

/** Forgets every count (tests start from a clean slate). */
export const resetPushTestLimits = () => sent.clear();
