import { writeFile } from "fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "~/app/api/rewind/share-image/route";
import { authBrowser, loginCode } from "../helpers/auth";
import { prisma } from "../helpers/db";
import { createEvent, createSiriusMatch, createUser } from "../helpers/factories";

const url = (query: string) => `http://localhost:3000/api/rewind/share-image?${query}`;
const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

afterEach(() => {
  vi.useRealTimers();
});

const signedIn = async () => {
  const { user } = await createUser();
  const browser = authBrowser();
  await browser.sendCode(user.email);
  await browser.signIn(user.email, await loginCode(user.email));
  return { user, cookie: browser.cookie() };
};

/** One paid football trip to Kalmar in November 2026, booked by `email`. */
const kalmarTrip = async (email: string) => {
  const event = await createEvent({ name: "Kalmar - 8 november", departure: new Date("2026-11-08T08:00:00Z") });
  const match = await createSiriusMatch({ kickoff: new Date("2026-11-08T14:00:00Z") });
  await prisma.vastraEvent.update({ where: { id: event.id }, data: { siriusMatchId: match.id, sport: "FOOTBALL" } });
  const participant = await prisma.participant.create({
    data: { name: "Me", email, phone: "070", eventId: event.id, busId: event.buses[0]!.id }
  });
  await prisma.stripePayment.create({
    data: { stripePaymentId: `pi_${participant.id}`, amount: 1, status: "SUCCEEDED", participants: { connect: { id: participant.id } } }
  });
};

describe("the rewind share image", () => {
  it("refuses signed-out requests", async () => {
    const res = await GET(new Request(url("sport=FOOTBALL&period=2026")));
    expect(res.status).toBe(401);
  });

  it("renders a private PNG for the signed-in user's open rewind", async () => {
    const { user, cookie } = await signedIn();
    await kalmarTrip(user.email);
    at("2026-12-05T12:00:00Z");

    const res = await GET(new Request(url("sport=FOOTBALL&period=2026"), { headers: { cookie } }));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("private");
    const png = Buffer.from(await res.arrayBuffer());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    // 1080×1920: width and height are the first two big-endian words of the IHDR chunk
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);
    if (process.env.REWIND_IMAGE_OUT) await writeFile(process.env.REWIND_IMAGE_OUT, png);
  });

  it("refuses a rewind that hasn't opened, isn't configured or is malformed", async () => {
    const { cookie } = await signedIn();
    at("2026-11-15T12:00:00Z");

    for (const query of ["sport=FOOTBALL&period=2026", "sport=FOOTBALL&period=2019", "sport=TENNIS&period=2026", "sport=FOOTBALL"]) {
      const res = await GET(new Request(url(query), { headers: { cookie } }));
      expect(res.status, query).toBe(404);
    }
  });
});
