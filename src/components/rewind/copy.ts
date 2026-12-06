/** Swedish number formatting: 4 200 */
export const formatNumber = (n: number) => n.toLocaleString("sv-SE");

/**
 * One-way road km from Borlänge to Uppsala (Rv 70 and Rv 72 via Avesta and Sala), the road Dalkurd took
 * when the club moved to Uppsala. Estimate: 141 km as the crow flies, about 180 km by road.
 */
export const DALKURD_MOVE_KM = 180;

/** How many times the distance would cover Dalkurd's move from Borlänge, or null if not once. */
export const kmComparison = (km: number) => {
  const moves = Math.floor(km / DALKURD_MOVE_KM);
  return moves < 1
    ? null
    : `Det är som att Rickard Malmström skulle göra om Dalkurdflytten ${plural(moves, "gång", "gånger")}.`;
};

export const hoursComparison = (hours: number) =>
  hours >= 24 ? `Det är mer än ${Math.floor(hours / 24)} dygn i buss.` : null;

export const percent = (rate: number) => `${Math.round(rate * 100)} %`;

export const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
