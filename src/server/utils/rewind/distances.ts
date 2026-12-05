import { Sport } from "~/generated/prisma/client";

interface Destination {
  arena: string;
  city: string;
  /** One-way road km from Uppsala Konsert & Kongress */
  km: number;
}

/*
 * One-way road distances from Uppsala to each opponent's home arena, keyed by teamKey.
 * Researched 2026-12 from route planners (rome2rio, distancecalculator.net, trippy, 1map), mostly
 * city to city. Where sources disagreed, the higher figure is used (the bus takes the E4).
 * "estimate" marks the ones no source covered. Add new opponents when they're promoted.
 */
const FOOTBALL: Record<string, Destination> = {
  hammarby: { arena: "Tele2 Arena", city: "Stockholm", km: 75 },
  djurgarden: { arena: "Tele2 Arena", city: "Stockholm", km: 75 },
  aik: { arena: "Strawberry Arena", city: "Solna", km: 65 },
  brommapojkarna: { arena: "Grimsta IP", city: "Stockholm", km: 66 },
  vasteras: { arena: "Hitachi Energy Arena", city: "Västerås", km: 78 },
  degerfors: { arena: "Stora Valla", city: "Degerfors", km: 237 },
  norrkoping: { arena: "PlatinumCars Arena", city: "Norrköping", km: 208 },
  elfsborg: { arena: "Borås Arena", city: "Borås", km: 476 },
  "ifk varnamo": { arena: "Finnvedsvallen", city: "Värnamo", km: 441 },
  "ifk goteborg": { arena: "Gamla Ullevi", city: "Göteborg", km: 454 },
  gais: { arena: "Gamla Ullevi", city: "Göteborg", km: 454 },
  orgryte: { arena: "Gamla Ullevi", city: "Göteborg", km: 454 },
  hacken: { arena: "Bravida Arena", city: "Göteborg", km: 454 },
  oster: { arena: "Myresjöhus Arena", city: "Växjö", km: 487 },
  kalmar: { arena: "Guldfågeln Arena", city: "Kalmar", km: 479 },
  halmstad: { arena: "Örjans Vall", city: "Halmstad", km: 574 },
  // Strandvallen is in Hällevik, about 12 km past Sölvesborg (572 km)
  mjallby: { arena: "Strandvallen", city: "Hällevik", km: 584 },
  malmo: { arena: "Eleda Stadion", city: "Malmö", km: 682 },
  helsingborg: { arena: "Olympia", city: "Helsingborg", km: 607 },
  sundsvall: { arena: "NP3 Arena", city: "Sundsvall", km: 314 }
};

const BANDY: Record<string, Destination> = {
  hammarby: { arena: "Zinkensdamms IP", city: "Stockholm", km: 72 },
  vasteras: { arena: "ABB Arena Syd", city: "Västerås", km: 78 },
  "tb vasteras": { arena: "ABB Arena Syd", city: "Västerås", km: 78 },
  "sandvikens aik": { arena: "Göransson Arena", city: "Sandviken", km: 125 },
  "broberg soderhamn": { arena: "Helsingehus Arena", city: "Söderhamn", km: 180 },
  "bollnas goif": { arena: "SBB Arena", city: "Bollnäs", km: 200 },
  edsbyn: { arena: "Dovista Arena", city: "Edsbyn", km: 234 },
  boltic: { arena: "Tingvalla Isstadion", city: "Karlstad", km: 283 },
  "villa lidkoping": { arena: "Sparbanken Lidköping Arena", city: "Lidköping", km: 334 },
  vetlanda: { arena: "MP Bolagen Arena", city: "Vetlanda", km: 391 },
  "gripen trollhattan": { arena: "Slättbergshallen", city: "Trollhättan", km: 393 },
  "ifk vanersborg": { arena: "Arena Vänersborg", city: "Vänersborg", km: 390 }, // estimate
  "aby tjureda": { arena: "Eriksson Arena", city: "Åby", km: 480 }, // estimate
  frillesas: { arena: "Sjöaremossen", city: "Väröbacka", km: 515 } // estimate
};

/** Where an away trip goes and how far it is, one way, or null for an opponent not in the table. */
export const oneWayKm = (sport: Sport, opponentKey: string): Destination | null =>
  (sport === Sport.FOTBOLL ? FOOTBALL : BANDY)[opponentKey] ?? null;
