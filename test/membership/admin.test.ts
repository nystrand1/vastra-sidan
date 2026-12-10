import { StripePaymentStatus } from "~/generated/prisma/client";
import { addMonths, subDays, subMonths } from "date-fns";
import { describe, expect, it } from "vitest";
import { adminCaller, publicCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  adminAddMemberInput,
  createHonoraryMembership,
  createMemberWith,
  createSeason,
  endSeason,
  familyMember,
  memberSignupInput
} from "../helpers/factories";
import { signUpAndPay } from "../helpers/flows";
import { getSentEmails } from "../mocks/ses";
import { fakeStripe } from "../mocks/stripe";

const findMember = (email: string) =>
  prisma.member.findUnique({
    where: { email },
    include: { memberships: true, stripePayments: true, familyMembers: true }
  });

describe("admin: add member", () => {
  it("is only available to admins", async () => {
    const { regular } = await createSeason();
    const input = adminAddMemberInput(regular);

    await expect(publicCaller().admin.addMember(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(userCaller().admin.addMember(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(await prisma.member.count()).toBe(0);
  });

  it("only offers honorary memberships that are on sale", async () => {
    await createSeason();
    const current = await createHonoraryMembership();
    await createHonoraryMembership({
      startDate: subMonths(new Date(), 14),
      endDate: subMonths(new Date(), 2)
    });

    const memberships = await adminCaller().admin.getAvailableMemberships();

    expect(memberships.map((m) => m.id)).toEqual([current.id]);
  });

  it("activates a membership straight away with a free payment, without Stripe", async () => {
    const honorary = await createHonoraryMembership();
    const input = adminAddMemberInput(honorary);

    await adminCaller().admin.addMember(input);

    const member = await findMember(input.email);
    expect(member?.memberships.map((m) => m.id)).toEqual([honorary.id]);
    expect(member?.stripePayments).toEqual([
      expect.objectContaining({
        stripePaymentId: `admin-comp-${member?.id}`,
        amount: 0,
        status: StripePaymentStatus.SUCCEEDED
      })
    ]);
    expect(fakeStripe.requests()).toHaveLength(0);
    expect(getSentEmails().map((e) => e.to)).toEqual([input.email]);
  });

  it("rejects a member who already has this membership", async () => {
    const honorary = await createHonoraryMembership();
    const input = adminAddMemberInput(honorary);
    await adminCaller().admin.addMember(input);

    await expect(adminCaller().admin.addMember(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Har redan detta medlemskap"
    });
  });

  it("rejects an unknown membership", async () => {
    const honorary = await createHonoraryMembership();

    await expect(
      adminCaller().admin.addMember(adminAddMemberInput(honorary, { membershipId: "does-not-exist" }))
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

});

describe("admin: add member, membership rules", () => {
  it("refuses a membership that isn't honorary", async () => {
    const { regular } = await createSeason();

    await expect(
      adminCaller().admin.addMember(adminAddMemberInput(regular))
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Bara hedersmedlemskap kan läggas till här"
    });
    expect(await prisma.member.count()).toBe(0);
  });

  it("makes an existing member honorary without changing their details", async () => {
    const { regular } = await createSeason();
    const honorary = await createHonoraryMembership();
    const existing = await createMemberWith({
      email: "gammal@test.se",
      firstName: "Anna",
      lastName: "Svensson",
      phone: "0701234567",
      memberships: [{ membership: regular, paidAt: new Date() }]
    });

    await adminCaller().admin.addMember(
      adminAddMemberInput(honorary, {
        email: existing.email,
        firstName: "Berit",
        lastName: "Andersson",
        phone: "0709999999"
      })
    );

    const member = await findMember(existing.email);
    expect(member?.memberships.map((m) => m.id).sort()).toEqual([regular.id, honorary.id].sort());
    expect(member).toMatchObject({ firstName: "Anna", lastName: "Svensson", phone: "0701234567" });
  });

  it("rejects a membership that isn't on sale", async () => {
    const expired = await createHonoraryMembership({
      startDate: subMonths(new Date(), 14),
      endDate: subMonths(new Date(), 2)
    });

    await expect(
      adminCaller().admin.addMember(adminAddMemberInput(expired))
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Medlemskapet går inte att lägga till just nu"
    });
    expect(await prisma.member.count()).toBe(0);
  });
});

describe("admin: add family member to an existing family", () => {
  const createFamily = async (kidCount = 1) => {
    const season = await createSeason();
    const input = memberSignupInput(season.family, {
      additionalMembers: Array.from({ length: kidCount }, () => familyMember())
    });
    await signUpAndPay(input);
    const owner = await findMember(input.email);
    return { season, owner: owner! };
  };

  it("adds the member to the owner's family membership and payment", async () => {
    const { season, owner } = await createFamily();
    const kid = familyMember();

    await adminCaller().admin.addFamilyMember({ ownerId: owner.id, member: kid });

    const member = await findMember(kid.email);
    expect(member).toMatchObject({ familyMemberShipOwnerId: owner.id, phone: owner.phone });
    expect(member?.memberships.map((m) => m.id)).toEqual([season.family.id]);
    expect(member?.stripePayments.map((p) => p.id).sort()).toEqual(
      owner.stripePayments.map((p) => p.id).sort()
    );
  });

  it("derives a plus-address when the member shares the owner's email", async () => {
    const { owner } = await createFamily();

    await adminCaller().admin.addFamilyMember({
      ownerId: owner.id,
      member: { firstName: "Kalle", lastName: "Svensson", email: owner.email }
    });

    const [localPart, domain] = owner.email.split("@");
    const member = await findMember(`${localPart}+kalle@${domain}`);
    expect(member?.familyMemberShipOwnerId).toBe(owner.id);
  });

  it("rejects an owner without a family membership", async () => {
    const { regular } = await createSeason();
    const input = memberSignupInput(regular);
    await signUpAndPay(input);
    const owner = await findMember(input.email);

    await expect(
      adminCaller().admin.addFamilyMember({ ownerId: owner!.id, member: familyMember() })
    ).rejects.toThrow("Owner does not have a family membership");
  });

  it("rejects a fifth family member", async () => {
    const { owner } = await createFamily(4);

    await expect(
      adminCaller().admin.addFamilyMember({ ownerId: owner.id, member: familyMember() })
    ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Familjen har redan 4 familjemedlemmar" });
  });

  it("attaches the current season's membership when the owner was also a member last season", async () => {
    const lastSeason = await createSeason();
    const input = memberSignupInput(lastSeason.family);
    await signUpAndPay(input);
    await endSeason(lastSeason);
    const thisSeason = await createSeason();
    await signUpAndPay({ ...input, membershipId: thisSeason.family.id });
    const owner = await findMember(input.email);
    const kid = familyMember();

    await adminCaller().admin.addFamilyMember({ ownerId: owner!.id, member: kid });

    const member = await findMember(kid.email);
    expect(member?.memberships.map((m) => m.id)).toEqual([thisSeason.family.id]);
  });

  describe("while two family seasons are active at once", () => {
    const createOverlap = async (laterKids: number) => {
      const current = await createSeason();
      const later = await createSeason({
        startDate: subDays(new Date(), 1),
        endDate: addMonths(new Date(), 14),
        name: "Medlemskap 2027"
      });
      const paidAt = subDays(new Date(), 5);
      const owner = await createMemberWith({
        lastName: "Ek",
        memberships: [
          { membership: current.family, paidAt },
          { membership: later.family, paidAt }
        ]
      });
      const kids = [];
      for (let i = 0; i < laterKids; i++) {
        kids.push(
          await createMemberWith({
            firstName: `Barn${i}`,
            familyOwnerId: owner.id,
            memberships: i === 0 ? [{ membership: current.family }, { membership: later.family }] : [{ membership: later.family }]
          })
        );
      }
      return { current, later, owner, kids };
    };

    it("adds the member to the latest-ending family membership, where the family card lists them", async () => {
      const { later, owner } = await createOverlap(1);
      const kid = familyMember();

      await adminCaller().admin.addFamilyMember({ ownerId: owner.id, member: kid });

      const added = await findMember(kid.email);
      expect(added?.memberships.map((m) => m.id)).toEqual([later.family.id]);
      const details = await adminCaller().admin.getMemberById({ id: owner.id });
      expect(details.familyMembers?.map((f) => f.email)).toContain(kid.email);
    });

    it("counts the latest-ending membership against the limit of four", async () => {
      const { owner } = await createOverlap(4);

      await expect(
        adminCaller().admin.addFamilyMember({ ownerId: owner.id, member: familyMember() })
      ).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Familjen har redan 4 familjemedlemmar" });
    });
  });
});
