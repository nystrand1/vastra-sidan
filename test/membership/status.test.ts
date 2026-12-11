import { addMonths, subMonths } from "date-fns";
import { describe, expect, it } from "vitest";
import { getMembershipStatus } from "~/server/utils/member/membershipStatus";
import { firstPassengerWithEmail } from "~/utils/event/firstPassengerWithEmail";
import { prisma } from "../helpers/db";
import {
  createExpiredSeason,
  createHonoraryMembership,
  createMemberWith,
  createSeason
} from "../helpers/factories";

const statusOf = (email: string) => getMembershipStatus(prisma, email);

describe("membership status", () => {
  it("is a member with a current regular membership", async () => {
    const season = await createSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: season.regular }] });

    expect(await statusOf("anna@test.se")).toEqual({ member: true, youth: false });
  });

  it("is a youth member with a current youth membership", async () => {
    const season = await createSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: season.youth }] });

    expect(await statusOf("anna@test.se")).toEqual({ member: true, youth: true });
  });

  it("counts an honorary membership", async () => {
    const honorary = await createHonoraryMembership();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: honorary }] });

    expect(await statusOf("anna@test.se")).toEqual({ member: true, youth: false });
  });

  it("counts a membership bought ahead for next season", async () => {
    const nextSeason = await createSeason({
      startDate: addMonths(new Date(), 2),
      endDate: addMonths(new Date(), 14)
    });
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: nextSeason.regular }] });

    expect(await statusOf("anna@test.se")).toEqual({ member: true, youth: false });
  });

  it("is not a member once every membership has ended", async () => {
    const ended = await createExpiredSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: ended.regular }] });

    expect(await statusOf("anna@test.se")).toEqual({ member: false, youth: false });
  });

  it("is not youth when only an ended membership was youth", async () => {
    const ended = await createExpiredSeason();
    const current = await createSeason();
    await createMemberWith({
      email: "anna@test.se",
      memberships: [{ membership: ended.youth }, { membership: current.regular }]
    });

    expect(await statusOf("anna@test.se")).toEqual({ member: true, youth: false });
  });

  it("is not a member when the membership was refunded", async () => {
    const season = await createSeason();
    await createMemberWith({
      email: "anna@test.se",
      memberships: [{ membership: season.regular, paidAt: subMonths(new Date(), 1), refunded: true }]
    });

    expect(await statusOf("anna@test.se")).toEqual({ member: false, youth: false });
  });

  it("matches the email however it is written", async () => {
    const season = await createSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: season.regular }] });

    expect(await statusOf(" Anna@Test.SE ")).toEqual({ member: true, youth: false });
  });

  it("is not a member for an unknown email", async () => {
    expect(await statusOf("okand@test.se")).toEqual({ member: false, youth: false });
  });
});

describe("first passenger with an email", () => {
  it("points each passenger at the first one with the same email", () => {
    expect(firstPassengerWithEmail(["a@x.se", "b@x.se", " A@x.se", "b@x.se"])).toEqual([0, 1, 0, 1]);
  });

  it("never groups empty emails", () => {
    expect(firstPassengerWithEmail(["", " ", "a@x.se"])).toEqual([0, 1, 2]);
  });
});
