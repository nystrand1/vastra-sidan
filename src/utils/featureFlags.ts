import { env } from "~/env.mjs";

export const featureFlags = {
  ENABLE_MEMBERSHIPS: env.NEXT_PUBLIC_ENABLE_MEMBERSHIPS === 'true',
  ENABLE_LOGIN: env.NEXT_PUBLIC_ENABLE_LOGIN === 'true',
  ENABLE_AWAYGAMES: env.NEXT_PUBLIC_ENABLE_AWAYGAMES === 'true',
  ENABLE_ANALYTICS: env.NEXT_PUBLIC_ENABLE_ANALYTICS === 'true',
  ENABLE_REWIND: env.NEXT_PUBLIC_ENABLE_REWIND === 'true',
  ENABLE_NOTIFICATIONS: env.NEXT_PUBLIC_ENABLE_NOTIFICATIONS === 'true',
  /**
   * Whether the site points people to sign in or sign up (the nav's buttons, the link in booking and
   * membership emails). Off, accounts still work for whoever is given /skapakonto or /loggain, e.g.
   * board members testing before launch. Only "false" turns it off.
   */
  ENABLE_ACCOUNT_LINKS: env.NEXT_PUBLIC_ENABLE_ACCOUNT_LINKS !== 'false',
}