import { Check } from "lucide-react";
import { type MembershipLookup } from "~/hooks/useMembershipLookups";

interface MembershipLineProps {
  /** The lookup of the first passenger with this email */
  lookup: MembershipLookup;
  /** The number (from 1) of an earlier passenger with the same email, or null */
  sharedWith: number | null;
}

/** Under a passenger's email: whether they get member price. */
export const MembershipLine = ({ lookup, sharedWith }: MembershipLineProps) => {
  if (lookup.state === "known" && lookup.member && lookup.usedOnTrip) {
    return (
      <p className="text-sm text-muted-foreground">
        Inte medlemspris (medlemskapet används redan på den här resan)
      </p>
    );
  }
  if (lookup.state === "known" && lookup.member && sharedWith !== null) {
    return (
      <p className="text-sm text-muted-foreground">
        Inte medlem (medlemskapet gäller passagerare {sharedWith})
      </p>
    );
  }
  if (lookup.state === "known" && lookup.member) {
    return (
      <p className="flex items-center gap-1 text-sm text-blue-300">
        <Check className="h-4 w-4" aria-hidden />
        Medlem (medlemspris)
      </p>
    );
  }
  if (lookup.state === "known") {
    return <p className="text-sm text-muted-foreground">Inte medlem</p>;
  }
  if (lookup.state === "unknown") {
    return <p className="text-sm text-muted-foreground">Medlemspris räknas när du betalar</p>;
  }
  return null;
};
