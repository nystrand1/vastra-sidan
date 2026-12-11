import { subHours } from "date-fns";
import { decodeHTML } from "entities";
import { sv } from "date-fns/locale/sv";
import type { VastraEvent } from "~/generated/prisma/client";
import { stripHtmlTags } from "~/server/api/routers/wordpress";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { isTrainEvent } from "~/utils/transport";

export type Copy = { title: string; body: string };
type TripEvent = Pick<VastraEvent, "name" | "description" | "date">;

/** WordPress text as plain characters: no tags, entities decoded, whitespace collapsed. */
const plainText = (html: string): string =>
  decodeHTML(stripHtmlTags(html)).replace(/\s+/g, " ").trim();

/** The text without tags, cut at a word boundary within `max` characters. */
export const excerpt = (html: string, max = 100): string => {
  const text = plainText(html);
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const lastSpace = cut.lastIndexOf(" ");
  const words = lastSpace > 0 ? cut.slice(0, lastSpace) : text.slice(0, max);
  return `${words.replace(/[\s.,;:]+$/, "")}…`;
};

export const newTripCopy = (event: TripEvent): Copy => ({
  title: `Ny bortaresa: ${event.name}`,
  body: "Bokningen är öppen – säkra din plats!"
});

export const extraBusCopy = (event: TripEvent): Copy => ({
  title: isTrainEvent(event)
    ? `Fler tågplatser till ${event.name}!`
    : `Extrabuss till ${event.name}!`,
  body: "Fler platser finns nu – anmäl dig nu!"
});

export const fewSeatsCopy = (event: TripEvent, freeSeats: number): Copy => ({
  title: `Snart fullt: ${event.name}`,
  body: freeSeats === 1 ? "Bara 1 plats kvar!" : `Bara ${freeSeats} platser kvar!`
});

export const cancelReminderCopy = (event: TripEvent): Copy => ({
  title: `Snart dags: ${event.name}`,
  body: `Kan du inte åka? Du kan ändra din bokning fram till ${formatSwedishTime(
    subHours(event.date, 36),
    "EEEE d MMMM 'kl.' HH:mm",
    { locale: sv }
  )}.`
});

/** "Ställ in bussen" (with the bus's name) or "Ställ in resa" (`busName` null). */
export const tripCancelledCopy = (
  event: TripEvent,
  busName: string | null,
  reason: string | null
): Copy => {
  const refund = "Alla som har betalat får tillbaka hela beloppet.";
  const why = reason?.trim().replace(/[.!]+$/, "");
  return {
    title: busName
      ? `${busName} till ${event.name} är inställd`
      : `Resan till ${event.name} är inställd`,
    body: why ? `${why}. ${refund}` : refund
  };
};

export const newsCopy = (post: { title: string; text: string }): Copy => ({
  title: `Nyhet: ${plainText(post.title)}`,
  body: excerpt(post.text)
});

export const chronicleCopy = (post: { title: string; text: string }): Copy => ({
  title: `Ny krönika: ${plainText(post.title)}`,
  body: excerpt(post.text)
});

export const newMembershipCopy = (membership: { name: string }): Copy => ({
  title: `${plainText(membership.name)} är här!`,
  body: "Bli medlem eller förnya ditt medlemskap nu!"
});
