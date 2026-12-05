import { describe, expect, it, vi } from "vitest";
import { adminCaller } from "../helpers/caller";

vi.mock("~/utils/featureFlags", () => ({
  featureFlags: { ENABLE_MEMBERSHIPS: true, ENABLE_LOGIN: true, ENABLE_AWAYGAMES: true, ENABLE_ANALYTICS: false, ENABLE_REWIND: false }
}));

describe("rewinds with the feature flag off", () => {
  it("shows no rewinds, not even to admins", async () => {
    expect(await adminCaller().user.getAvailableRewinds()).toEqual([]);
    await expect(adminCaller().user.getRewind({ sport: "FOTBOLL", period: "2026" })).rejects.toThrow();
  });
});
