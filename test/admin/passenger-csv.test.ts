import { describe, expect, it } from "vitest";
import { buildPassengerCsv } from "~/utils/passengerCsv";

describe("buildPassengerCsv", () => {
  const anna = { name: "Anna Lindqvist", email: "anna@exempel.se", phone: "0734120855", member: true, youth: false, bus: "Buss 8", note: null };

  it("keeps today's header and row format", () => {
    expect(buildPassengerCsv([anna]).split("\n")).toEqual([
      "Namn,Email,Telefon,Medlem,Ungdom,Buss,Övrigt",
      "Anna Lindqvist,anna@exempel.se,'0734120855,Ja,Nej,Buss 8,"
    ]);
  });

  it("quotes fields that would break a column", () => {
    const row = buildPassengerCsv([{ ...anna, note: 'Endast hem, "sent"' }]).split("\n")[1];
    expect(row).toBe(`Anna Lindqvist,anna@exempel.se,'0734120855,Ja,Nej,Buss 8,"Endast hem, ""sent"""`);
    expect(buildPassengerCsv([{ ...anna, note: "rad 1\nrad 2" }])).toContain('"rad 1\nrad 2"');
  });

  it("sorts by bus naturally, then name, without touching the input", () => {
    const input = [
      { ...anna, name: "Bo", bus: "Buss 10" },
      { ...anna, name: "Åsa", bus: "Buss 2" },
      { ...anna, name: "Cia", bus: "Buss 2" }
    ];
    const names = buildPassengerCsv(input).split("\n").slice(1).map((r) => r.split(",")[0]);
    expect(names).toEqual(["Cia", "Åsa", "Bo"]);
    expect(input.map((p) => p.name)).toEqual(["Bo", "Åsa", "Cia"]);
  });
});
