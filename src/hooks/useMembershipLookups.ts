import { useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { api } from "~/utils/api";
import { normaliseEmail } from "~/utils/email";

export type MembershipLookup =
  | { state: "idle" }
  | { state: "loading" }
  /** `usedOnTrip`: the membership already holds a member seat on this trip */
  | { state: "known"; member: boolean; youth: boolean; usedOnTrip: boolean }
  /** Over the lookup limit, or the lookup failed: the price is settled when paying */
  | { state: "unknown" };

/** The first part of every lookup's query key: invalidate it when a booking's seats are given back. */
export const MEMBERSHIP_LOOKUP_KEY = "membershipStatus";

/** How long an email has to stay unchanged before it is looked up. */
const LOOKUP_DELAY_MS = 400;

const isEmail = (email: string) => z.string().email().safeParse(email).success;

/**
 * Each passenger's membership, looked up by email once the email looks complete and has stopped
 * changing. Each email is looked up once, however many passengers use it. With the trip, so a
 * membership that already holds a member seat on it shows as used.
 */
export const useMembershipLookups = (emails: string[], eventId: string): MembershipLookup[] => {
  const current = emails.map(normaliseEmail);
  const currentKey = JSON.stringify(current);
  const [settled, setSettled] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(JSON.parse(currentKey) as string[]), LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentKey]);

  const utils = api.useUtils();
  const toLookUp = [...new Set(settled)].filter(isEmail);
  const queries = useQueries({
    queries: toLookUp.map((email) => ({
      queryKey: [MEMBERSHIP_LOOKUP_KEY, eventId, email],
      // Sent as POST (a mutation on the server), so the email stays out of the URL
      queryFn: () => utils.client.eventPayment.membershipStatus.mutate({ email, eventId }),
      staleTime: Infinity,
      retry: false
    }))
  });
  const queryByEmail = new Map(toLookUp.map((email, i) => [email, queries[i]]));

  return current.map((email): MembershipLookup => {
    if (!isEmail(email)) return { state: "idle" };
    const query = queryByEmail.get(email);
    // Complete, and waiting for the typing to stop
    if (!query) return { state: "loading" };
    if (query.isError) return { state: "unknown" };
    if (query.data === undefined) return { state: "loading" };
    if (query.data === null) return { state: "unknown" };
    return {
      state: "known",
      member: query.data.member,
      youth: query.data.youth,
      usedOnTrip: query.data.usedOnTrip
    };
  });
};
