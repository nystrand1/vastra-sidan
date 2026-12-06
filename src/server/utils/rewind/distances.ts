import { Sport } from "~/generated/prisma/client";

interface Destination {
  arena: string;
  city: string;
  /** One-way road km from Uppsala Konsert & Kongress */
  km: number;
  /** Where the city is, for the rewind's map (to about a kilometre) */
  lat: number;
  lng: number;
}

/*
 * One-way road distances from Uppsala to each opponent's home arena, keyed by teamKey.
 * Researched 2026-12 from route planners (rome2rio, distancecalculator.net, trippy, 1map), mostly
 * city to city. Where sources disagreed, the higher figure is used (the bus takes the E4).
 * "estimate" marks the ones no source covered. Add new opponents when they're promoted.
 */
const FOOTBALL: Record<string, Destination> = {
  hammarby: { arena: "Tele2 Arena", city: "Stockholm", km: 75, lat: 59.29, lng: 18.08 },
  djurgarden: { arena: "Tele2 Arena", city: "Stockholm", km: 75, lat: 59.29, lng: 18.08 },
  aik: { arena: "Strawberry Arena", city: "Solna", km: 65, lat: 59.37, lng: 18.0 },
  brommapojkarna: { arena: "Grimsta IP", city: "Stockholm", km: 66, lat: 59.35, lng: 17.9 },
  vasteras: { arena: "Hitachi Energy Arena", city: "Västerås", km: 78, lat: 59.61, lng: 16.55 },
  degerfors: { arena: "Stora Valla", city: "Degerfors", km: 237, lat: 59.24, lng: 14.43 },
  norrkoping: { arena: "PlatinumCars Arena", city: "Norrköping", km: 208, lat: 58.59, lng: 16.17 },
  elfsborg: { arena: "Borås Arena", city: "Borås", km: 476, lat: 57.73, lng: 12.94 },
  "ifk varnamo": { arena: "Finnvedsvallen", city: "Värnamo", km: 441, lat: 57.19, lng: 14.05 },
  "ifk goteborg": { arena: "Gamla Ullevi", city: "Göteborg", km: 454, lat: 57.71, lng: 11.98 },
  gais: { arena: "Gamla Ullevi", city: "Göteborg", km: 454, lat: 57.71, lng: 11.98 },
  orgryte: { arena: "Gamla Ullevi", city: "Göteborg", km: 454, lat: 57.71, lng: 11.98 },
  hacken: { arena: "Bravida Arena", city: "Göteborg", km: 454, lat: 57.72, lng: 11.94 },
  oster: { arena: "Myresjöhus Arena", city: "Växjö", km: 487, lat: 56.88, lng: 14.81 },
  kalmar: { arena: "Guldfågeln Arena", city: "Kalmar", km: 479, lat: 56.68, lng: 16.32 },
  halmstad: { arena: "Örjans Vall", city: "Halmstad", km: 574, lat: 56.67, lng: 12.86 },
  // Strandvallen is in Hällevik, about 12 km past Sölvesborg (572 km)
  mjallby: { arena: "Strandvallen", city: "Hällevik", km: 584, lat: 56.01, lng: 14.7 },
  malmo: { arena: "Eleda Stadion", city: "Malmö", km: 682, lat: 55.58, lng: 12.99 },
  helsingborg: { arena: "Olympia", city: "Helsingborg", km: 607, lat: 56.05, lng: 12.7 },
  sundsvall: { arena: "NP3 Arena", city: "Sundsvall", km: 314, lat: 62.39, lng: 17.31 }
};

const BANDY: Record<string, Destination> = {
  hammarby: { arena: "Zinkensdamms IP", city: "Stockholm", km: 72, lat: 59.31, lng: 18.05 },
  vasteras: { arena: "ABB Arena Syd", city: "Västerås", km: 78, lat: 59.61, lng: 16.55 },
  "tb vasteras": { arena: "ABB Arena Syd", city: "Västerås", km: 78, lat: 59.61, lng: 16.55 },
  "sandvikens aik": { arena: "Göransson Arena", city: "Sandviken", km: 125, lat: 60.62, lng: 16.78 },
  "broberg soderhamn": { arena: "Helsingehus Arena", city: "Söderhamn", km: 180, lat: 61.3, lng: 17.06 },
  "bollnas goif": { arena: "SBB Arena", city: "Bollnäs", km: 200, lat: 61.35, lng: 16.39 },
  edsbyn: { arena: "Dovista Arena", city: "Edsbyn", km: 234, lat: 61.38, lng: 15.82 },
  boltic: { arena: "Tingvalla Isstadion", city: "Karlstad", km: 283, lat: 59.38, lng: 13.5 },
  "villa lidkoping": { arena: "Sparbanken Lidköping Arena", city: "Lidköping", km: 334, lat: 58.5, lng: 13.16 },
  vetlanda: { arena: "MP Bolagen Arena", city: "Vetlanda", km: 391, lat: 57.43, lng: 15.08 },
  "gripen trollhattan": { arena: "Slättbergshallen", city: "Trollhättan", km: 393, lat: 58.28, lng: 12.29 },
  "ifk vanersborg": { arena: "Arena Vänersborg", city: "Vänersborg", km: 390, lat: 58.38, lng: 12.32 }, // estimate
  "aby tjureda": { arena: "Eriksson Arena", city: "Åby", km: 480, lat: 56.95, lng: 14.8 }, // estimate
  frillesas: { arena: "Sjöaremossen", city: "Väröbacka", km: 515, lat: 57.25, lng: 12.22 } // estimate
};

/** Where an away trip goes and how far it is, one way, or null for an opponent not in the table. */
export const oneWayKm = (sport: Sport, opponentKey: string): Destination | null =>
  (sport === Sport.FOOTBALL ? FOOTBALL : BANDY)[opponentKey] ?? null;
