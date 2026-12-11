import { useEffect, useState } from "react";
import { z } from "zod";
import { api } from "~/utils/api";
import { normaliseEmail } from "~/utils/email";

export type MembershipLookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "known"; member: boolean; youth: boolean }
  /** Over the lookup limit, or the lookup failed: the price is settled when paying */
  | { state: "unknown" };

/** How long an email has to stay unchanged before it is looked up. */
const LOOKUP_DELAY_MS = 400;

const isEmail = (email: string) => z.string().email().safeParse(email).success;

/**
 * Each passenger's membership, looked up by email once the email looks complete and has stopped
 * changing. Each email is looked up once, however many passengers use it.
 */
export const useMembershipLookups = (emails: string[]): MembershipLookup[] => {
  const current = emails.map(normaliseEmail);
  const currentKey = JSON.stringify(current);
  const [settled, setSettled] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(JSON.parse(currentKey) as string[]), LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [currentKey]);

  const toLookUp = [...new Set(settled)].filter(isEmail);
  const queries = api.useQueries((t) =>
    toLookUp.map((email) =>
      t.eventPayment.membershipStatus({ email }, { staleTime: Infinity, retry: false })
    )
  );
  const queryByEmail = new Map(toLookUp.map((email, i) => [email, queries[i]]));

  return current.map((email): MembershipLookup => {
    const query = queryByEmail.get(email);
    if (!query) return { state: "idle" };
    if (query.isError) return { state: "unknown" };
    if (query.data === undefined) return { state: "loading" };
    if (query.data === null) return { state: "unknown" };
    return { state: "known", member: query.data.member, youth: query.data.youth };
  });
};
