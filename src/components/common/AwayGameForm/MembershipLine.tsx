import { Check } from "lucide-react";
import { type MembershipLookup } from "~/hooks/useMembershipLookups";

interface MembershipLineProps {
  /** The lookup of the first passenger with this email */
  lookup: MembershipLookup;
  /** An earlier passenger has the same email */
  shared: boolean;
}

const Muted = ({ children }: { children: string }) => (
  // role="status" (a polite live region) so screen readers announce the text
  // when an email lookup settles, not only when the page loads
  <p role="status" className="text-sm text-muted-foreground">
    {children}
  </p>
);

/** Under a passenger's email: whether they get member price. Nothing until the email looks complete. */
export const MembershipLine = ({ lookup, shared }: MembershipLineProps) => {
  if (lookup.state === "loading") return <Muted>Verifierar medlemskap...</Muted>;
  if (lookup.state === "unknown") return <Muted>Medlemspris räknas när du betalar</Muted>;
  if (lookup.state !== "known") return null;
  if (!lookup.member) return <Muted>Inte medlem</Muted>;
  // Check usedOnTrip before shared: when this membership already holds the only
  // member seat on the trip, that specific reason should win over the generic
  // "one seat per member per trip" line used for duplicate emails.
  if (lookup.usedOnTrip) return <Muted>Medlemskapet är redan använt på denna resa</Muted>;
  if (shared) return <Muted>Medlemspriset kan bara nyttjas en gång per medlem och resa</Muted>;
  return (
    <p className="flex items-center gap-1 text-sm text-blue-300">
      <Check className="h-4 w-4" aria-hidden />
      Medlem!
    </p>
  );
};
