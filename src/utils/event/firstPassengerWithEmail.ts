import { normaliseEmail } from "~/utils/email";

/**
 * For each passenger, the index of the first passenger in the booking with the same email.
 * A membership gives member price to that first passenger only. Empty emails are never grouped.
 */
export const firstPassengerWithEmail = (emails: string[]): number[] => {
  const firstIndex = new Map<string, number>();
  return emails.map((email, index) => {
    const key = normaliseEmail(email);
    if (!key) return index;
    const first = firstIndex.get(key);
    if (first !== undefined) return first;
    firstIndex.set(key, index);
    return index;
  });
};
