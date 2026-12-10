import { describe, expect, it } from "vitest";
import {
  TYPE_ORDER,
  buildMemberCsv,
  formatKronor,
  formatSwedishDate,
  matchPayments,
  memberMatchesSearch,
  paymentText,
  typeLabel
} from "~/utils/adminMembers";

const m25 = { id: "m25", type: "REGULAR" as const, startDate: new Date("2025-01-01"), endDate: new Date("2025-12-31") };
const m26 = { id: "m26", type: "FAMILY" as const, startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") };
const hon = { id: "hon", type: "HONORARY" as const, startDate: new Date("2025-01-01"), endDate: new Date("2099-12-31") };
const pay = (id: string, at: string, membershipId: string | null = null, refunded = false, stripePaymentId = `pi_${id}`) =>
  ({ id, stripePaymentId, createdAt: new Date(at), membershipId, refunded });
const p25 = pay("p25", "2025-02-01");
const p26 = pay("p26", "2026-03-01");

describe("member helpers", () => {
  it("matches old unlinked payments to the right season", () => {
    const map = matchPayments([m26, hon, m25], [p26, p25]);
    expect(map.get("m25")?.id).toBe("p25");
    expect(map.get("m26")?.id).toBe("p26");
    expect(map.get("hon")).toBeNull();
  });
  it("prefers a linked payment and never reuses one", () => {
    const map = matchPayments([m25, m26], [pay("pl", "2026-03-14", "m26"), p25, p26]);
    expect(map.get("m26")?.id).toBe("pl");
    expect(map.get("m25")?.id).toBe("p25");
    expect(matchPayments([hon], [p25]).get("hon")).toBeNull();
    expect(matchPayments([m25], [pay("x", "2025-03-01", "other")]).get("m25")).toBeNull();
  });
  it("only uses unlinked payments made while the membership was on sale", () => {
    expect(matchPayments([m25], [p26]).get("m25")).toBeNull();
    expect(matchPayments([m26], [p25]).get("m26")).toBeNull();
  });
  it("skips refunded payments", () => {
    expect(matchPayments([m25], [pay("r", "2025-02-01", null, true)]).get("m25")).toBeNull();
    expect(matchPayments([m26], [pay("old", "2026-02-01", "m26", true), pay("new", "2026-01-15", "m26")]).get("m26")?.id).toBe("new");
    expect(matchPayments([m26], [pay("a", "2026-02-01", "m26"), pay("b", "2026-04-01", "m26")]).get("m26")?.id).toBe("b");
  });
  it("counts a card payment once, admin rows one by one", () => {
    const twice = matchPayments([m25, { ...m25, id: "m25b" }], [pay("a", "2025-02-01", null, false, "pi_same"), pay("b", "2025-02-01", null, false, "pi_same")]);
    expect([...twice.values()].filter(Boolean)).toHaveLength(1);
    const admin = matchPayments([m25, m26], [pay("c1", "2025-02-01", null, false, "admin-comp-o"), pay("c2", "2026-02-01", null, false, "admin-comp-o")]);
    expect(admin.get("m25")?.id).toBe("c1");
    expect(admin.get("m26")?.id).toBe("c2");
  });
  it("merges duplicate card rows, keeping the link and the refund from any of them", () => {
    const linkedOnSecond = matchPayments(
      [m25, m26],
      [pay("a", "2025-02-01", null, false, "pi_dup"), pay("b", "2025-02-01", "m26", false, "pi_dup")]
    );
    expect(linkedOnSecond.get("m26")?.id).toBe("a");
    expect(linkedOnSecond.get("m26")?.membershipId).toBe("m26");
    expect(linkedOnSecond.get("m25")).toBeNull();
    const refundedOnSecond = matchPayments(
      [m25],
      [pay("a", "2025-02-01", "m25", false, "pi_dup"), pay("b", "2025-02-01", "m25", true, "pi_dup")]
    );
    expect(refundedOnSecond.get("m25")?.refunded).toBe(true);
    const input = [pay("a", "2025-02-01", null, false, "pi_dup"), pay("b", "2025-02-01", null, true, "pi_dup")];
    matchPayments([m25], input);
    expect(input[0]?.refunded).toBe(false);
  });
  it("labels types, amounts and payments", () => {
    expect(TYPE_ORDER.map(typeLabel)).toEqual(["Ordinarie", "Ungdom", "Familj", "Heders"]);
    expect(formatKronor(25000)).toBe("250 kr");
    expect(formatKronor(0)).toBe("0 kr");
    expect(formatKronor(12345)).toBe("123,45 kr");
    expect(paymentText({ amount: 40000, stripePaymentId: "pi_1", refunded: false }, "FAMILY")).toBe("400 kr · Stripe");
    expect(paymentText({ amount: 0, stripePaymentId: "admin-comp-x", refunded: false }, "HONORARY")).toBe("0 kr · Admin");
    expect(paymentText({ amount: 25000, stripePaymentId: "pi_2", refunded: true }, "REGULAR")).toBe("250 kr · Stripe · Återbetald");
    expect(paymentText(null, "HONORARY")).toBe("Hedersmedlem");
    expect(paymentText(null, "REGULAR")).toBe("Ingen betalning hittad");
    expect(formatSwedishDate(new Date("2025-02-01T12:00:00Z"))).toBe("1 feb 2025");
    expect(formatSwedishDate(new Date("2026-03-14T12:00:00Z"))).toBe("14 mars 2026");
  });
  it("searches name, email and phone", () => {
    const row = { name: "Anna Lindqvist", email: "anna.lindqvist@example.com", phone: "070-174 06 12" };
    expect(memberMatchesSearch(row, "")).toBe(true);
    expect(memberMatchesSearch(row, " lindq ")).toBe(true);
    expect(memberMatchesSearch(row, "ANNA.L")).toBe(true);
    expect(memberMatchesSearch(row, "0701740612")).toBe(true);
    expect(memberMatchesSearch(row, "070 174")).toBe(true);
    expect(memberMatchesSearch(row, "174-06")).toBe(true);
    expect(memberMatchesSearch(row, "anna 07")).toBe(false);
    expect(memberMatchesSearch(row, "kalle")).toBe(false);
  });
  it("builds the member CSV", () => {
    expect(buildMemberCsv([
      { name: "Svensson, Anna", email: "a@x.se", phone: "070-1", type: "FAMILY" },
      { name: 'Bo "B" Ek', email: "b@x.se", phone: "", type: "HONORARY" }
    ])).toBe(
      "Namn,Email,Telefon,Typ av medlemskap\n" +
      "\"Svensson, Anna\",a@x.se,'070-1,Familjemedlemskap\n" +
      "\"Bo \"\"B\"\" Ek\",b@x.se,',Hedersmedlemskap"
    );
  });
});
