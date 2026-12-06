import { describe, expect, it, vi } from "vitest";
import { adminCaller, userCaller } from "../helpers/caller";

vi.mock("~/utils/featureFlags", () => ({
  featureFlags: { ENABLE_MEMBERSHIPS: true, ENABLE_LOGIN: true, ENABLE_AWAYGAMES: true, ENABLE_ANALYTICS: false, ENABLE_REWIND: false }
}));

describe("rewinds with the feature flag off", () => {
  it("shows users no rewinds", async () => {
    expect(await userCaller().user.getAvailableRewinds()).toEqual([]);
    await expect(userCaller().user.getRewind({ sport: "FOOTBALL", period: "2026" })).rejects.toThrow(/NOT_FOUND|hittades inte/i);
  });

  it("lets admins check every configured rewind before launch", async () => {
    expect(await adminCaller().user.getAvailableRewinds()).toEqual([
      { sport: "FOOTBALL", period: "2026", label: "2026" },
      { sport: "BANDY", period: "2025-26", label: "Säsongen 2025/26" }
    ]);
    await expect(adminCaller().user.getRewind({ sport: "FOOTBALL", period: "2026" })).resolves.toMatchObject({ trips: 0 });
  });
});
