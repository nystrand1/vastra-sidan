import { describe, expect, it } from "vitest";
import {
  salesByDaysBeforeMatch,
  toDailySales
} from "~/components/common/TicketStatistics/ticketData";

const at = (iso: string, ticketsSold: number) => ({ createdAt: Date.parse(iso), ticketsSold });

describe("tickets sold per day", () => {
  it("counts the first day from its own first record", () => {
    expect(
      toDailySales([at("2027-04-01T08:00:00Z", 1000), at("2027-04-01T20:00:00Z", 1300)])
    ).toEqual([{ day: "2027-04-01", sold: 300 }]);
  });

  it("counts later days from the day before's last count", () => {
    expect(
      toDailySales([
        at("2027-04-01T08:00:00Z", 1000),
        at("2027-04-01T20:00:00Z", 1300),
        at("2027-04-02T08:00:00Z", 1400),
        at("2027-04-02T20:00:00Z", 1550)
      ])
    ).toEqual([
      { day: "2027-04-01", sold: 300 },
      { day: "2027-04-02", sold: 250 }
    ]);
  });

  it("splits days at Swedish midnight, not UTC", () => {
    // 23:30 UTC on 1 April is 01:30 on 2 April in Uppsala
    expect(
      toDailySales([at("2027-04-01T12:00:00Z", 1000), at("2027-04-01T23:30:00Z", 1100)])
    ).toEqual([
      { day: "2027-04-01", sold: 0 },
      { day: "2027-04-02", sold: 100 }
    ]);
  });

  it("shows a day with no records as a gap, and doesn't put the gap's sales on the next day", () => {
    expect(
      toDailySales([
        at("2027-04-01T12:00:00Z", 1000),
        at("2027-04-03T08:00:00Z", 1500),
        at("2027-04-03T20:00:00Z", 1600)
      ])
    ).toEqual([
      { day: "2027-04-01", sold: 0 },
      { day: "2027-04-02", sold: null },
      { day: "2027-04-03", sold: 100 }
    ]);
  });

  it("is empty without records", () => {
    expect(toDailySales([])).toEqual([]);
  });
});

describe("sales by days before the match", () => {
  const kickoff = Date.parse("2027-04-12T13:00:00Z");

  it("keeps the last count nearest each whole day before kickoff", () => {
    const byDay = salesByDaysBeforeMatch(
      [
        at("2027-04-10T12:00:00Z", 5000),
        at("2027-04-10T13:15:00Z", 5100),
        at("2027-04-11T13:00:00Z", 6000)
      ],
      kickoff
    );
    expect([...byDay]).toEqual([
      [2, 5100],
      [1, 6000]
    ]);
  });

  it("leaves out records from kickoff on", () => {
    const byDay = salesByDaysBeforeMatch(
      [at("2027-04-11T13:00:00Z", 6000), at("2027-04-12T14:00:00Z", 9000)],
      kickoff
    );
    expect([...byDay]).toEqual([[1, 6000]]);
  });
});
