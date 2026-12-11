import { describe, expect, it } from "vitest";
import {
  busLabel,
  compareBusNames,
  isUpcoming,
  pastYearOptions,
  relativeDay,
  seatTotals,
  sportLabel,
  tripHeading
} from "~/utils/adminTrips";

describe("admin trip helpers", () => {
  const now = new Date("2026-12-26T13:00:00Z"); // 14:00 Stockholm

  it("keeps a trip upcoming for its whole departure day", () => {
    expect(isUpcoming(new Date("2026-12-26T12:15:00Z"), now)).toBe(true); // left 13:15 today
    expect(isUpcoming(new Date("2026-12-25T23:30:00Z"), now)).toBe(true); // 00:30 today
    expect(isUpcoming(new Date("2026-12-25T22:30:00Z"), now)).toBe(false); // 23:30 yesterday
  });

  it("says how far away a trip is", () => {
    const morning = new Date("2026-12-09T10:00:00Z");
    expect(relativeDay(new Date("2026-12-09T18:00:00Z"), morning)).toBe("idag");
    expect(relativeDay(new Date("2026-12-10T05:00:00Z"), morning)).toBe("imorgon");
    expect(relativeDay(new Date("2026-12-26T12:15:00Z"), morning)).toBe("om 17 dagar");
  });

  it("strips the date from synced trip names only", () => {
    expect(tripHeading("Västerås SK - 05 januari")).toBe("Västerås SK");
    expect(tripHeading("Kalmar - 1 maj")).toBe("Kalmar");
    expect(tripHeading("IFK Göteborg - 13 september")).toBe("IFK Göteborg");
    expect(tripHeading("Bortamatch 3")).toBe("Bortamatch 3");
    expect(tripHeading("Hammarby - Djurgården")).toBe("Hammarby - Djurgården");
  });

  it("sorts buses naturally", () => {
    expect(["Buss 10", "Buss 2", "Buss 1"].sort(compareBusNames)).toEqual(["Buss 1", "Buss 2", "Buss 10"]);
  });

  it("labels buses and totals", () => {
    expect(busLabel({ seats: 49, passengers: 49 })).toBe("Full");
    expect(busLabel({ seats: 49, passengers: 50 })).toBe("Full");
    expect(busLabel({ seats: 49, passengers: 22 })).toBe("22/49");
    expect(seatTotals([{ seats: 49, passengers: 49 }, { seats: 49, passengers: 22 }])).toEqual({ taken: 71, seats: 98, full: false });
    expect(seatTotals([{ seats: 49, passengers: 49 }]).full).toBe(true);
    expect(seatTotals([])).toEqual({ taken: 0, seats: 0, full: false });
    expect(sportLabel("BANDY")).toBe("Bandy");
    expect(sportLabel(null)).toBeNull();
  });

  it("labels a cancelled bus and leaves it out of the totals", () => {
    expect(busLabel({ seats: 50, passengers: 50, cancelled: true })).toBe("Inställd");
    expect(busLabel({ seats: 50, passengers: 3, cancelled: true })).toBe("Inställd");
    expect(
      seatTotals([
        { seats: 50, passengers: 3, cancelled: true },
        { seats: 20, passengers: 20, cancelled: false }
      ])
    ).toEqual({ taken: 20, seats: 20, full: true });
  });

  it("picks the year filter's options and default", () => {
    expect(pastYearOptions([new Date("2026-03-01"), new Date("2025-09-01"), new Date("2026-10-01")], new Date("2026-12-09")))
      .toEqual({ years: [2026, 2025], defaultYear: 2026 });
    expect(pastYearOptions([new Date("2025-09-01")], new Date("2026-01-05"))).toEqual({ years: [2025], defaultYear: 2025 });
    expect(pastYearOptions([], new Date("2026-01-05"))).toEqual({ years: [], defaultYear: "all" });
  });
});
