import { formatInTimeZone } from "date-fns-tz";
import { Sport } from "~/generated/prisma/client";

/**
 * A guess at a trip's sport for the admin list, to make confirming quick. Never stored: a guessed
 * sport doesn't count in any rewind. "bandy"/"fotboll" in the name or description wins, then the
 * month (Nov–Mar bandy, Apr–Oct football).
 */
export const suggestSport = (event: { name: string; description: string; date: Date }): Sport => {
  const text = `${event.name} ${event.description}`.toLowerCase();
  if (text.includes("bandy")) return Sport.BANDY;
  if (text.includes("fotboll")) return Sport.FOOTBALL;
  const month = Number(formatInTimeZone(event.date, "Europe/Stockholm", "M"));
  return month >= 4 && month <= 10 ? Sport.FOOTBALL : Sport.BANDY;
};
