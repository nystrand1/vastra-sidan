import { Sport } from "~/generated/prisma/client";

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
 * "Djurgården" and "Djurgaarden" give "djurgarden", "Vaesteraas SK" gives "vasteras",
 * "Edsbyns IF Bandyförening" and "Edsbyn" give "edsbyn".
 */
export const teamKey = (name: string): string => {
  const words = name
    .toLowerCase()
    .replace(/[åä]/g, "a")
    .replace(/ö/g, "o")
    .replace(/é/g, "e")
    // TheSportsDB writes ä as ae, ö as oe and å as aa ("Vaesteraas SK")
    .replace(/ae/g, "a")
    .replace(/oe/g, "o")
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

/**
 * A match's opponent, as a teamKey: from the stored team names with the aliases as they are now, so
 * adding an alias also reaches matches synced before it.
 */
export const matchOpponent = (match: { siriusHome: boolean; homeTeam: string; awayTeam: string }): string =>
  teamKey(match.siriusHome ? match.awayTeam : match.homeTeam);

/** The opponent in an event name built by the WordPress sync: "{enemyTeam} - {dd MMMM}". */
export const opponentFromEventName = (eventName: string): string => {
  const separator = eventName.lastIndexOf(" - ");
  return (separator === -1 ? eventName : eventName.slice(0, separator)).trim();
};

/** Short names supporters use, by teamKey. Add new opponents when they're promoted. */
const ABBREVIATIONS: Record<Sport, Record<string, string>> = {
  [Sport.FOOTBALL]: {
    hammarby: "HIF",
    djurgarden: "DIF",
    aik: "AIK",
    brommapojkarna: "BP",
    vasteras: "VSK",
    degerfors: "DEG",
    norrkoping: "NOR",
    elfsborg: "IFE",
    "ifk varnamo": "IFKV",
    "ifk goteborg": "IFK",
    gais: "GAIS",
    orgryte: "ÖIS",
    hacken: "BKH",
    oster: "ÖIF",
    kalmar: "KFF",
    halmstad: "HBK",
    mjallby: "MAIF",
    malmo: "MFF",
    helsingborg: "HBG",
    sundsvall: "GIF",
    "varbergs bois": "VAR",
    gefle: "GEF",
    "orebro sk": "ÖSK"
  },
  [Sport.BANDY]: {
    hammarby: "HIF",
    vasteras: "VSK",
    "tb vasteras": "TBV",
    "sandvikens aik": "SAIK",
    "broberg soderhamn": "BRO",
    "bollnas goif": "BOL",
    edsbyn: "EDS",
    boltic: "BOG",
    "villa lidkoping": "VLBK",
    vetlanda: "VET",
    "gripen trollhattan": "GRI",
    "ifk vanersborg": "IFKV",
    "aby tjureda": "ÅT",
    frillesas: "FRI"
  }
};

/** "MFF" for Malmö FF; an unknown club gets the first three letters of its name. */
export const teamAbbreviation = (sport: Sport, name: string): string =>
  ABBREVIATIONS[sport][teamKey(name)] ?? name.replace(/[^\p{L}]/gu, "").slice(0, 3).toUpperCase();
