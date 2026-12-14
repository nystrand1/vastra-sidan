import { createHourlyCounter } from "~/server/utils/hourlyCounter";

/** Sign-in codes sent to one email per hour. */
export const loginCodeSends = createHourlyCounter(5);

/** Failed sign-ins with a code for one email per hour. */
export const failedLoginCodes = createHourlyCounter(15);

/** Forgets every count (tests start from a clean slate). */
export const resetEmailLimits = () => {
  loginCodeSends.clear();
  failedLoginCodes.clear();
};
