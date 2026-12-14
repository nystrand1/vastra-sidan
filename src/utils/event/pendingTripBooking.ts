/**
 * The client secret of this tab's unpaid booking on a trip, so a reload or going back (which
 * skip "Avbryt") can still give its seats back. In sessionStorage: per tab, so another tab's
 * payment in progress is never cancelled. The secret proves the booking is this browser's.
 */
const key = (eventId: string) => `vss-pending-trip-booking:${eventId}`;

export const rememberPendingTripBooking = (eventId: string, clientSecret: string) => {
  try {
    sessionStorage.setItem(key(eventId), clientSecret);
  } catch {
    // Storage can be blocked; the booking then waits out its 15-minute hold.
  }
};

export const forgetPendingTripBooking = (eventId: string) => {
  try {
    sessionStorage.removeItem(key(eventId));
  } catch {
    // Nothing to forget.
  }
};

export const readPendingTripBooking = (eventId: string): string | null => {
  try {
    return sessionStorage.getItem(key(eventId));
  } catch {
    return null;
  }
};
