/** Swedish number formatting: 4 200 */
export const formatNumber = (n: number) => n.toLocaleString("sv-SE");

const COMPARISONS = [
  { km: 3600, text: "ungefär som Uppsala–Lissabon" },
  { km: 2500, text: "ungefär som Uppsala–Rom" },
  { km: 2000, text: "ungefär som Uppsala–Paris" },
  { km: 1200, text: "ungefär som Uppsala–Kiruna" },
  { km: 450, text: "längre än Uppsala–Göteborg" }
];

/** Something to compare a distance with, or null for short distances. */
export const kmComparison = (km: number) => COMPARISONS.find((c) => km >= c.km)?.text ?? null;

export const hoursComparison = (hours: number) =>
  hours >= 24 ? `Det är mer än ${Math.floor(hours / 24)} dygn i buss.` : null;

export const percent = (rate: number) => `${Math.round(rate * 100)} %`;

export const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
