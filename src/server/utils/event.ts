import { isBefore, subHours } from "date-fns";
import type { VastraEvent } from "~/generated/prisma/client";

export const isEventCancelable = (eventDate: Date) => {
  // You can't cancel within 36 hours of the departure
  const thirtySixHoursBeforeDeparture = subHours(eventDate, 36);
  const today = new Date();

  const isWithin36Hours = isBefore(today, thirtySixHoursBeforeDeparture);

  return isWithin36Hours;

}
/** What one traveller pays for the trip, in SEK. */
export const getParticipantCost = (
  participant: { youth: boolean; member: boolean },
  event: Pick<VastraEvent, "defaultPrice" | "memberPrice" | "youthPrice" | "youthMemberPrice">
) => {
  if (participant.youth && participant.member) {
    return event.youthMemberPrice;
  } else if (participant.youth && !participant.member) {
    return event.youthPrice;
  } else if (!participant.youth && participant.member) {
    return event.memberPrice;
  } else {
    return event.defaultPrice;
  }
};
