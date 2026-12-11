import { describe, expect, it } from "vitest";
import { appRouter } from "~/server/api/root";
import { clientIp } from "~/server/utils/clientIp";
import { publicCaller } from "../helpers/caller";
import { createMemberWith, createSeason } from "../helpers/factories";

describe("membership lookup", () => {
  it("answers whether an email is a member", async () => {
    const season = await createSeason();
    await createMemberWith({ email: "anna@test.se", memberships: [{ membership: season.youth }] });

    await expect(publicCaller().eventPayment.membershipStatus({ email: "Anna@test.se" })).resolves.toEqual({
      member: true,
      youth: true
    });
    await expect(publicCaller().eventPayment.membershipStatus({ email: "okand@test.se" })).resolves.toEqual({
      member: false,
      youth: false
    });
  });

  it("answers null after 100 lookups an hour from one address", async () => {
    const caller = publicCaller({ ip: "203.0.113.5" });
    for (let i = 0; i < 100; i++) {
      expect(await caller.eventPayment.membershipStatus({ email: `x${i}@test.se` })).not.toBeNull();
    }

    expect(await caller.eventPayment.membershipStatus({ email: "x@test.se" })).toBeNull();
    expect(
      await publicCaller({ ip: "203.0.113.6" }).eventPayment.membershipStatus({ email: "x@test.se" })
    ).not.toBeNull();
  });

  it("is sent as POST, so emails stay out of URLs, server logs and Sentry", () => {
    // Queries go as GET with their input in the URL; mutations go as POST with it in the body
    const procedures = appRouter._def.procedures as unknown as Record<string, { _def: { type: string } } | undefined>;
    expect(procedures["eventPayment.membershipStatus"]?._def.type).toBe("mutation");
  });

  it("does not limit callers without an address", async () => {
    const caller = publicCaller();
    for (let i = 0; i < 101; i++) {
      expect(await caller.eventPayment.membershipStatus({ email: `x${i}@test.se` })).not.toBeNull();
    }
  });
});

describe("client address", () => {
  it("uses the socket address on a direct connection", () => {
    expect(
      clientIp({ headers: { "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "198.51.100.7" } })
    ).toBe("198.51.100.7");
  });

  it("uses the address the local proxy added, not one the client sent", () => {
    expect(
      clientIp({ headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" }, socket: { remoteAddress: "127.0.0.1" } })
    ).toBe("198.51.100.7");
  });

  it("treats an IPv4-mapped loopback as the local proxy", () => {
    expect(
      clientIp({ headers: { "x-forwarded-for": "198.51.100.7" }, socket: { remoteAddress: "::ffff:127.0.0.1" } })
    ).toBe("198.51.100.7");
  });

  it("is null without an address", () => {
    expect(clientIp({ headers: {}, socket: {} })).toBeNull();
  });
});
