import { addMonths, subMonths } from "date-fns";
import { describe, expect, it } from "vitest";
import { adminCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createExpiredSeason,
  createHonoraryMembership,
  createMemberWith,
  createSeason
} from "../helpers/factories";

describe("admin: member page", () => {
  it("opens a member whose membership has ended", async () => {
    const old = await createExpiredSeason();
    const member = await createMemberWith({
      memberships: [{ membership: old.regular, paidAt: addMonths(old.regular.startDate, 1) }]
    });

    const details = await adminCaller().admin.getMemberById({ id: member.id });

    expect(details.activeMembership).toBeNull();
    expect(details.familyMembers).toBeNull();
    expect(details.history).toHaveLength(1);
    expect(details.history[0]).toMatchObject({
      name: "Medlemskap 2025",
      type: "REGULAR",
      payment: "250 kr · Stripe"
    });
  });

  it("shows admin-added and refunded payments, newest first", async () => {
    const old = await createExpiredSeason();
    const current = await createSeason();
    const member = await createMemberWith({
      memberships: [
        { membership: old.regular, paidAt: addMonths(old.regular.startDate, 1), refunded: true },
        { membership: current.family, paidAt: addMonths(current.family.startDate, 1), adminComp: true }
      ]
    });

    const details = await adminCaller().admin.getMemberById({ id: member.id });

    expect(details.history.map((h) => h.payment)).toEqual(["0 kr · Admin", "250 kr · Stripe · Återbetald"]);
  });

  it("gives an honorary member without a payment no date", async () => {
    const honorary = await createHonoraryMembership();
    const member = await createMemberWith({ memberships: [{ membership: honorary }] });

    const details = await adminCaller().admin.getMemberById({ id: member.id });

    expect(details.activeMembership).toMatchObject({ type: "HONORARY", becameMemberAt: null });
    expect(details.history[0]?.payment).toBe("Hedersmedlem");
    expect(details.history[0]?.date).toEqual(honorary.startDate);
  });

  it("lists the family for a family member, owner marked", async () => {
    const { family } = await createSeason();
    const paidAt = subMonths(new Date(), 1);
    const owner = await createMemberWith({ lastName: "Ek", memberships: [{ membership: family, paidAt }] });
    const a = await createMemberWith({ firstName: "Alma", familyOwnerId: owner.id, memberships: [{ membership: family }] });
    await createMemberWith({ firstName: "Bo", familyOwnerId: owner.id, memberships: [{ membership: family }] });

    const details = await adminCaller().admin.getMemberById({ id: a.id });

    expect(details.familyMembers).toHaveLength(2);
    expect(details.familyMembers?.filter((f) => f.isOwner).map((f) => f.id)).toEqual([owner.id]);
    expect(details.isFamilyOwner).toBe(false);
    expect(details.familyName).toBe("Ek");
  });

  it("leaves out family members who didn't renew", async () => {
    const old = await createExpiredSeason();
    const current = await createSeason();
    const paidAt = subMonths(new Date(), 1);
    const owner = await createMemberWith({
      memberships: [{ membership: current.family, paidAt }]
    });
    const a = await createMemberWith({ familyOwnerId: owner.id, memberships: [{ membership: current.family }] });
    await createMemberWith({ familyOwnerId: owner.id, memberships: [{ membership: old.family }] });

    const details = await adminCaller().admin.getMemberById({ id: owner.id });

    expect(details.familyMembers?.map((f) => f.id)).toEqual([a.id]);
  });

  it("saves name, email and phone", async () => {
    const member = await createMemberWith({ memberships: [] });

    await adminCaller().admin.updateMember({
      id: member.id,
      firstName: "Anna-Karin",
      lastName: "Ek",
      email: "NY@Test.se",
      phone: ""
    });

    const row = await prisma.member.findUniqueOrThrow({ where: { id: member.id } });
    expect(row).toMatchObject({ firstName: "Anna-Karin", lastName: "Ek", email: "ny@test.se", phone: "" });
  });

  it("refuses an email another member has", async () => {
    const other = await createMemberWith({ memberships: [] });
    const member = await createMemberWith({ memberships: [] });

    await expect(
      adminCaller().admin.updateMember({
        id: member.id,
        firstName: "Nytt",
        lastName: "Namn",
        email: other.email.toUpperCase(),
        phone: "070"
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "E-postadressen används redan av en annan medlem."
    });

    const row = await prisma.member.findUniqueOrThrow({ where: { id: member.id } });
    expect(row).toMatchObject({ firstName: member.firstName, lastName: member.lastName, email: member.email });
  });

  it("is only available to admins", async () => {
    const member = await createMemberWith({ memberships: [] });
    const caller = userCaller();

    await expect(caller.admin.getMemberById({ id: member.id })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller.admin.updateMember({ id: member.id, firstName: "A", lastName: "B", email: "a@b.se", phone: "" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
