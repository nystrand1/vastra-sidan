import { addDays, addMonths, addWeeks } from "date-fns";
import { describe, expect, it } from "vitest";
import { StripeRefundStatus } from "~/generated/prisma/client";
import { adminCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createExpiredSeason,
  createHonoraryMembership,
  createMemberWith,
  createSeason
} from "../helpers/factories";

describe("admin: member list", () => {
  it("is only available to admins", async () => {
    await expect(userCaller().admin.getMemberList({ kind: "active" })).rejects.toMatchObject({
      code: "UNAUTHORIZED"
    });
  });

  it("lists active members, honorary included", async () => {
    const { regular, family } = await createSeason();
    const honorary = await createHonoraryMembership();
    const paidAt = addDays(new Date(), -10);
    const solo = await createMemberWith({ memberships: [{ membership: regular, paidAt }] });
    const owner = await createMemberWith({ lastName: "Ek", memberships: [{ membership: family, paidAt }] });
    const relative = await createMemberWith({
      lastName: "Lind",
      familyOwnerId: owner.id,
      memberships: [{ membership: family }]
    });
    const hedern = await createMemberWith({ memberships: [{ membership: honorary }] });

    const rows = await adminCaller().admin.getMemberList({ kind: "active" });

    expect(rows).toHaveLength(4);
    const byId = (id: string) => rows.find((r) => r.id === id);
    expect(byId(solo.id)).toMatchObject({ type: "REGULAR", isFamilyOwner: false, familyName: null, becameMemberAt: paidAt });
    expect(byId(owner.id)).toMatchObject({ isFamilyOwner: true, familyName: "Ek" });
    expect(byId(relative.id)).toMatchObject({ isFamilyOwner: false, familyName: "Ek" });
    expect(byId(hedern.id)).toMatchObject({ type: "HONORARY", becameMemberAt: null });
  });

  it("uses each season's own payment date", async () => {
    const old = await createExpiredSeason();
    const current = await createSeason();
    const paid2025 = addMonths(old.regular.startDate, 1);
    const paid2026 = addWeeks(current.regular.startDate, 1);
    const member = await createMemberWith({
      memberships: [
        { membership: old.regular, paidAt: paid2025, linked: false },
        { membership: current.regular, paidAt: paid2026, linked: false }
      ]
    });

    const caller = adminCaller();
    const past = await caller.admin.getMemberList({ kind: "season", wordpressId: old.regular.wordpressId });
    const active = await caller.admin.getMemberList({ kind: "active" });

    expect(past).toHaveLength(1);
    expect(past[0]).toMatchObject({ id: member.id, becameMemberAt: paid2025, membershipName: "Medlemskap 2025" });
    expect(active[0]).toMatchObject({ id: member.id, becameMemberAt: paid2026 });
  });

  it("lists honorary members in every season, as honorary", async () => {
    const old = await createExpiredSeason();
    const current = await createSeason();
    const honorary = await createHonoraryMembership();
    const hedern = await createMemberWith({ memberships: [{ membership: honorary }] });
    // Honorary who also paid for both seasons: shown as honorary, once
    const alsoPaid = await createMemberWith({
      memberships: [
        { membership: honorary },
        { membership: old.regular, paidAt: addMonths(old.regular.startDate, 1) },
        { membership: current.regular, paidAt: addWeeks(current.regular.startDate, 1) }
      ]
    });
    const lapsed = await createMemberWith({ memberships: [{ membership: old.regular }] });
    const caller = adminCaller();

    const past = await caller.admin.getMemberList({ kind: "season", wordpressId: old.regular.wordpressId });
    const now = await caller.admin.getMemberList({ kind: "season", wordpressId: current.regular.wordpressId });

    const asHonorary = { type: "HONORARY", membershipName: "Hedersmedlemskap", becameMemberAt: null };
    expect(past).toHaveLength(3);
    expect(past.find((r) => r.id === lapsed.id)).toMatchObject({ type: "REGULAR" });
    expect(past.find((r) => r.id === hedern.id)).toMatchObject(asHonorary);
    expect(past.find((r) => r.id === alsoPaid.id)).toMatchObject(asHonorary);
    expect(now).toHaveLength(2);
    expect(now.find((r) => r.id === hedern.id)).toMatchObject(asHonorary);
    expect(now.find((r) => r.id === alsoPaid.id)).toMatchObject(asHonorary);
    // Honorary membership never runs out, so they always renewed
    expect(
      (await caller.admin.getMemberList({ kind: "notRenewed", wordpressId: old.regular.wordpressId })).map((r) => r.id)
    ).toEqual([lapsed.id]);
  });

  it("lists an honorary member once when the honorary row shares a season's id", async () => {
    const old = await createExpiredSeason();
    const honorary = await createHonoraryMembership({ wordpressId: old.regular.wordpressId });
    const hedern = await createMemberWith({ memberships: [{ membership: honorary }] });
    const caller = adminCaller();

    expect(await caller.admin.getMemberList({ kind: "season", wordpressId: old.regular.wordpressId })).toMatchObject([
      { id: hedern.id, type: "HONORARY" }
    ]);
    expect(await caller.admin.getMemberList({ kind: "notRenewed", wordpressId: old.regular.wordpressId })).toEqual([]);
    const seasons = await caller.admin.getMemberSeasons();
    expect(seasons.filter((s) => s.wordpressId === old.regular.wordpressId)).toHaveLength(1);
  });

  it("lists who didn't renew after a season", async () => {
    const old = await createExpiredSeason();
    const current = await createSeason();
    const now = new Date();
    const future = await createSeason({
      startDate: addMonths(now, 2),
      endDate: addMonths(now, 14),
      name: "Medlemskap 2027"
    });
    const a = await createMemberWith({ memberships: [{ membership: old.regular }] });
    await createMemberWith({ memberships: [{ membership: old.regular }, { membership: current.regular }] });
    await createMemberWith({ memberships: [{ membership: old.regular }, { membership: future.regular }] });

    const rows = await adminCaller().admin.getMemberList({
      kind: "notRenewed",
      wordpressId: old.regular.wordpressId
    });

    expect(rows.map((r) => r.id)).toEqual([a.id]);
  });

  it("dates the list by refunded and admin-added payments as the payment rules say", async () => {
    const { regular, family } = await createSeason();
    const paidAt = addDays(new Date(), -10);
    // A linked payment still counts when it is the only one, even once refunded.
    const refundedLinked = await createMemberWith({ memberships: [{ membership: regular, paidAt }] });
    const payment = await prisma.stripePayment.findFirstOrThrow({ where: { members: { some: { id: refundedLinked.id } } } });
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: "re_list_refund",
        amount: payment.amount,
        status: StripeRefundStatus.REFUNDED,
        originalPaymentId: payment.id,
        members: { connect: { id: refundedLinked.id } }
      }
    });
    // An old unlinked payment is skipped once refunded, so there is no date.
    const refundedUnlinked = await createMemberWith({
      memberships: [{ membership: regular, paidAt, linked: false }]
    });
    await prisma.stripeRefund.create({
      data: {
        stripeRefundId: "re_list_unlinked",
        amount: 25000,
        status: StripeRefundStatus.REFUNDED,
        originalPaymentId: (
          await prisma.stripePayment.findFirstOrThrow({ where: { members: { some: { id: refundedUnlinked.id } } } })
        ).id,
        members: { connect: { id: refundedUnlinked.id } }
      }
    });
    const comp = await createMemberWith({ memberships: [{ membership: family, paidAt, adminComp: true }] });

    const rows = await adminCaller().admin.getMemberList({ kind: "active" });

    const byId = (id: string) => rows.find((r) => r.id === id);
    expect(byId(refundedLinked.id)).toMatchObject({ type: "REGULAR", becameMemberAt: paidAt });
    expect(byId(refundedUnlinked.id)).toMatchObject({ type: "REGULAR", becameMemberAt: null });
    expect(byId(comp.id)).toMatchObject({ type: "FAMILY", becameMemberAt: paidAt });
  });

  it("is only available to admins for the season list", async () => {
    await expect(userCaller().admin.getMemberSeasons()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns seasons newest first, without honorary", async () => {
    await createExpiredSeason();
    await createSeason();
    await createHonoraryMembership();

    const seasons = await adminCaller().admin.getMemberSeasons();

    expect(seasons).toMatchObject([
      { name: "Medlemskap 2026", ended: false },
      { name: "Medlemskap 2025", ended: true }
    ]);
  });
});
