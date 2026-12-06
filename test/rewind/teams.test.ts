import { describe, expect, it } from "vitest";
import { isSirius, opponentFromEventName, teamAbbreviation, teamKey } from "~/server/utils/rewind/teams";

describe("team names", () => {
  it("gives the same key to every spelling of a club", () => {
    expect(teamKey("Djurgården")).toBe(teamKey("Djurgaarden"));
    expect(teamKey("IFK Göteborg")).toBe(teamKey("IFK Gothenburg"));
    expect(teamKey("Malmö FF")).toBe(teamKey("Malmo FF"));
    expect(teamKey("Edsbyn")).toBe(teamKey("Edsbyns IF Bandyförening"));
    expect(teamKey("Villa Lidköping")).toBe(teamKey("Villa-Lidköping BK"));
    expect(teamKey("Häcken")).toBe(teamKey("Hacken"));
    // TheSportsDB spells some clubs with ae for ä, oe for ö and aa for å
    expect(teamKey("Västerås SK")).toBe(teamKey("Vaesteraas SK"));
    expect(teamKey("Mjällby AIF")).toBe(teamKey("Mjaellby AIF"));
    expect(teamKey("Örebro SK")).toBe(teamKey("Oerebro SK"));
    expect(teamKey("Öster")).toBe(teamKey("Osters IF"));
    expect(teamKey("Hammarby")).toBe(teamKey("Hammarby IF"));
    expect(teamKey("Broberg/Söderhamn")).toBe(teamKey("Broberg/Söderhamn BIF"));
    expect(teamKey("AIK")).not.toBe(teamKey("GAIS"));
    expect(teamKey("Västerås SK")).not.toBe(teamKey("TB Västerås"));
  });

  it("gives WordPress' short names and the sources' long names the same key", () => {
    const same: [string, string][] = [
      ["Halmstad", "Halmstads BK"],
      ["Mjällby", "Mjällby AIF"],
      ["Örgryte", "Örgryte IS"],
      ["Djurgården", "Djurgårdens IF"],
      ["Norrköping", "IFK Norrköping"],
      ["Sundsvall", "GIF Sundsvall"],
      ["Helsingborg", "Helsingborgs IF"],
      ["Västerås", "Västerås SK"],
      ["VSK", "Västerås SK"],
      ["Sandviken", "Sandvikens AIK"],
      ["Bollnäs", "Bollnäs GOIF BF"],
      ["Gripen", "Gripen Trollhättan BK"],
      ["Vänersborg", "IFK Vänersborg"],
      ["Boltic", "IF Boltic"],
      ["Åby/Tjureda", "Åby/Tjureda IF"],
      ["Frillesås", "Frillesås BK"]
    ];
    for (const [short, long] of same) {
      expect(teamKey(short), `${short} / ${long}`).toBe(teamKey(long));
    }
  });

  it("recognises Sirius in both sources", () => {
    expect(isSirius("Sirius")).toBe(true);
    expect(isSirius("IK Sirius")).toBe(true);
    expect(isSirius("Hammarby IF")).toBe(false);
  });

  it("reads the opponent from an event name built by the WordPress sync", () => {
    expect(opponentFromEventName("Hammarby - 26 december")).toBe("Hammarby");
    expect(opponentFromEventName("Villa-Lidköping - 07 november")).toBe("Villa-Lidköping");
  });

  it("abbreviates a club the way supporters do, by its key", () => {
    expect(teamAbbreviation("FOOTBALL", "Malmö FF")).toBe("MFF");
    expect(teamAbbreviation("FOOTBALL", "IFK Norrköping")).toBe("NOR");
    expect(teamAbbreviation("FOOTBALL", "Västerås SK")).toBe("VSK");
    expect(teamAbbreviation("BANDY", "Edsbyns IF Bandyförening")).toBe("EDS");
  });

  it("abbreviates an unknown club by its first three letters", () => {
    expect(teamAbbreviation("FOOTBALL", "Okänt FK")).toBe("OKÄ");
  });
});

