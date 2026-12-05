/** Club-form words that say nothing about which club it is ("Hammarby IF" = "Hammarby"). */
const FORM_WORDS = new Set(["if", "ik", "is", "bk", "ff", "aif", "bif", "bandyforening"]);

/** Spellings that still differ once normalised, mapped to one key. Add new ones as they turn up. */
const ALIASES: Record<string, string> = {
  // Football
  "ifk gothenburg": "ifk goteborg",
  osters: "oster",
  halmstads: "halmstad",
  djurgardens: "djurgarden",
  "ifk norrkoping": "norrkoping",
  "gif sundsvall": "sundsvall",
  helsingborgs: "helsingborg",
  // Västerås SK plays both sports; TB Västerås stays its own club
  "vasteras sk": "vasteras",
  vsk: "vasteras",
  // Bandy
  edsbyns: "edsbyn",
  sandviken: "sandvikens aik",
  sandvikens: "sandvikens aik",
  bollnas: "bollnas goif",
  "bollnas goif bf": "bollnas goif",
  gripen: "gripen trollhattan",
  vanersborg: "ifk vanersborg"
};

/**
 * One key per club, whatever the source or WordPress calls it:
 * "Djurgården" and "Djurgaarden" give "djurgarden", "Edsbyns IF Bandyförening" and "Edsbyn" give "edsbyn".
 */
export const teamKey = (name: string): string => {
  const words = name
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/é/g, "e")
    .replace(/aa/g, "a")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const meaningful = words.filter((word) => !FORM_WORDS.has(word));
  const key = (meaningful.length > 0 ? meaningful : words).join(" ");
  return ALIASES[key] ?? key;
};

export const isSirius = (name: string): boolean => teamKey(name) === "sirius";

/** The opponent in an event name built by the WordPress sync: "{enemyTeam} - {dd MMMM}". */
export const opponentFromEventName = (eventName: string): string => {
  const separator = eventName.lastIndexOf(" - ");
  return (separator === -1 ? eventName : eventName.slice(0, separator)).trim();
};
