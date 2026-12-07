export const formatNumber = (n: number) => n.toLocaleString("sv-SE");

export const formatSigned = (n: number) =>
  (n < 0 ? "−" : "+") + formatNumber(Math.abs(n));

/** "8 d 3 h" for a point between whole days, "8 dagar" on a whole day. */
export const formatDaysLeft = (daysLeft: number) => {
  const totalHours = Math.round(daysLeft * 24);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (hours === 0) return days === 1 ? "1 dag" : `${days} dagar`;
  return `${days} d ${hours} h`;
};

/** Series colours: blue for the chosen game, then colours that differ in lightness as well as hue. */
export const SERIES_COLORS = {
  current: "#3b82f6",
  previous: "#f59e0b",
  average: "#94a3b8",
  extra: ["#2dd4bf", "#c084fc", "#f472b6", "#a3e635"]
};
