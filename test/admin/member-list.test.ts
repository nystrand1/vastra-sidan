import { addDays, addMonths, addWeeks } from "date-fns";
import { describe, expect, it } from "vitest";
import { adminCaller, userCaller } from "../helpers/caller";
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

  it("ignores honorary rows that share a season's id", async () => {
    const old = await createExpiredSeason();
    const honorary = await createHonoraryMembership({ wordpressId: old.regular.wordpressId });
    await createMemberWith({ memberships: [{ membership: honorary }] });
    const caller = adminCaller();

    expect(await caller.admin.getMemberList({ kind: "season", wordpressId: old.regular.wordpressId })).toEqual([]);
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
