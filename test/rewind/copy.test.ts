import { describe, expect, it } from "vitest";
import { kmComparison } from "~/components/rewind/copy";

describe("kmComparison", () => {
  it("counts how many times the distance would cover Dalkurd's move from Borlänge to Uppsala", () => {
    // 180 km from Borlänge to Uppsala: 9 922 km covers it 55 times
    expect(kmComparison(9922)).toBe("Det är som att Rickard Malmström skulle göra om Dalkurdflytten 55 gånger.");
  });

  it("says gång for exactly one move", () => {
    expect(kmComparison(180)).toBe("Det är som att Rickard Malmström skulle göra om Dalkurdflytten 1 gång.");
  });

  it("has nothing to say when the distance is shorter than one move", () => {
    expect(kmComparison(179)).toBeNull();
  });

  it("writes large counts the Swedish way, with a space that does not break", () => {
    expect(kmComparison(180 * 1200)).toBe("Det är som att Rickard Malmström skulle göra om Dalkurdflytten 1\u00a0200 gånger.");
  });
});
