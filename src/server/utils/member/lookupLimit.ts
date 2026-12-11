import { createHourlyCounter } from "~/server/utils/hourlyCounter";

/** Membership lookups from the booking form, per IP address and hour. */
export const membershipLookups = createHourlyCounter(100);

/** Forgets every count (tests start from a clean slate). */
export const resetMembershipLookups = () => membershipLookups.clear();
