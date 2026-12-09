import { addHours } from "date-fns";
import { describe, expect, it } from "vitest";
import { Role } from "~/generated/prisma/client";
import { env } from "~/env.mjs";
import { adminCaller, publicCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import {
  createEvent,
  createParticipant,
  createPushDevice,
  createUser
} from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";

const compose = {
  title: "Hej",
  body: "Något har hänt",
  audience: { type: "topic", topic: "announcements" } as const
};

describe("admin push procedures", () => {
  it("only admins", async () => {
    await expect(userCaller().notifications.admin.send(compose)).rejects.toMatchObject({
      code: "UNAUTHORIZED"
    });
    await expect(userCaller().notifications.admin.history({})).rejects.toMatchObject({
      code: "UNAUTHORIZED"
    });
  });

  it("sends to a topic", async () => {
    const on = await createPushDevice();
    const off = await createPushDevice({ topics: { announcements: false } });

    expect(await adminCaller({ id: "admin-1" }).notifications.admin.send(compose)).toEqual({
      recipientCount: 1
    });
    await settlePushes();

    expect(getPushRequests().map((r) => r.endpoint)).toEqual([on.endpoint]);
    expect(getPushRequests().map((r) => r.endpoint)).not.toContain(off.endpoint);
    expect(await prisma.pushMessage.findFirstOrThrow()).toMatchObject({
      kind: "ADMIN",
      sentByUserId: "admin-1",
      audience: "Från föreningen"
    });
    expect(getPushRequests()[0]!.urgency).toBe("normal");
  });

  it("sends to one bus's travellers, urgently", async () => {
    const event = await createEvent({
      buses: [
        { name: "Buss 1", seats: 5 },
        { name: "Buss 2", seats: 5 }
      ]
    });
    const [bus1, bus2] = event.buses;
    const devices = [];
    for (const bus of [bus1!, bus2!]) {
      const { user } = await createUser();
      const participant = await createParticipant({ eventId: event.id, busId: bus.id });
      await prisma.participant.update({ where: { id: participant.id }, data: { email: user.email } });
      devices.push(await createPushDevice({ userId: user.id }));
    }

    const result = await adminCaller().notifications.admin.send({
      ...compose,
      audience: { type: "trip", eventId: event.id, busId: bus2!.id }
    });
    await settlePushes();

    expect(result.recipientCount).toBe(1);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([devices[1]!.endpoint]);
    expect(getPushRequests()[0]!.urgency).toBe("high");
    expect(await prisma.pushMessage.findFirstOrThrow()).toMatchObject({
      audience: `Resenärer: ${event.name}, Buss 2`,
      eventId: event.id,
      busId: bus2!.id
    });
  });

  it("says not found for an unknown trip or a bus of another trip", async () => {
    const event = await createEvent();
    const other = await createEvent();
    const send = (audience: { type: "trip"; eventId: string; busId?: string }) =>
      adminCaller().notifications.admin.send({ ...compose, audience });

    await expect(send({ type: "trip", eventId: "nope" })).rejects.toMatchObject({
      code: "NOT_FOUND"
    });
    await expect(
      send({ type: "trip", eventId: event.id, busId: other.buses[0]!.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await prisma.pushMessage.count()).toBe(0);
  });

  it("previews the number of devices", async () => {
    await createPushDevice();
    await createPushDevice();
    await createPushDevice({ topics: { announcements: false } });
    const admin = adminCaller();

    const { recipientCount } = await admin.notifications.admin.preview({
      audience: compose.audience
    });
    expect(recipientCount).toBe(2);
    expect((await admin.notifications.admin.send(compose)).recipientCount).toBe(recipientCount);
  });

  it("rejects links that leave the site", async () => {
    const admin = adminCaller();
    const offSite = [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "evil.example/bortaresor",
      "https://vastrasidan.se.evil.example/bortaresor",
      "https://evil.example/https://www.vastrasidan.se/",
      "https://user:secret@www.vastrasidan.se/bortaresor",
      "ftp://www.vastrasidan.se/bortaresor",
      "javascript:alert(1)"
    ];
    for (const path of offSite) {
      await expect(admin.notifications.admin.send({ ...compose, path })).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringContaining("Länken måste gå till vastrasidan.se")
      });
    }
    for (const path of ["/bortaresor/1", "/nyheter?x=1"]) {
      await expect(admin.notifications.admin.send({ ...compose, path })).resolves.toBeDefined();
    }
  });

  it("turns a pasted link to the site into a path", async () => {
    const admin = adminCaller();
    const pasted = [
      [
        "https://www.vastrasidan.se/bortaresor/1?ref=x#buss",
        "/bortaresor/1?ref=x&utm_source=push&utm_campaign=admin#buss"
      ],
      ["http://VASTRASIDAN.se/nyheter", "/nyheter?utm_source=push&utm_campaign=admin"],
      ["  www.vastrasidan.se/kronikor  ", "/kronikor?utm_source=push&utm_campaign=admin"],
      ["https://www.vastrasidan.se", "/?utm_source=push&utm_campaign=admin"],
      [`${env.NEXT_PUBLIC_WEBSITE_URL}/notiser`, "/notiser?utm_source=push&utm_campaign=admin"]
    ];
    for (const [path] of pasted) {
      await admin.notifications.admin.send({ ...compose, path });
    }
    const urls = (await prisma.pushMessage.findMany({ select: { url: true } })).map(
      (message) => message.url
    );
    expect(urls.sort()).toEqual(pasted.map(([, url]) => url).sort());
  });

  it("rejects a 51-character title and a 151-character body", async () => {
    const admin = adminCaller();
    await expect(
      admin.notifications.admin.send({ ...compose, title: "a".repeat(51) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      admin.notifications.admin.send({ ...compose, body: "a".repeat(151) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("test sends only to the admin's own devices", async () => {
    const { user: admin } = await createUser({ role: Role.ADMIN });
    const { user: other } = await createUser();
    const mine = await createPushDevice({ userId: admin.id });
    await createPushDevice({ userId: other.id });
    await createPushDevice();

    const result = await adminCaller({ id: admin.id }).notifications.admin.sendTestToMe({
      title: "Test",
      body: "Hej"
    });
    await settlePushes();

    expect(result.recipientCount).toBe(1);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([mine.endpoint]);
    expect(await prisma.pushMessage.findFirstOrThrow()).toMatchObject({
      kind: "TEST",
      audience: "Test"
    });
  });

  it("lists active trips from a day ago, soonest first, with buses by name", async () => {
    const now = new Date();
    const later = await createEvent({ departure: addHours(now, 100) });
    const sooner = await createEvent({
      departure: addHours(now, 10),
      buses: [
        { name: "Buss 2", seats: 5 },
        { name: "Buss 1", seats: 5 }
      ]
    });
    await createEvent({ departure: addHours(now, -30) });
    await createEvent({ departure: addHours(now, 20), active: false });
    const recent = await createEvent({ departure: addHours(now, -2) });

    const trips = await adminCaller().notifications.admin.trips();

    expect(trips.map((t) => t.id)).toEqual([recent.id, sooner.id, later.id]);
    expect(trips[1]!.buses.map((b) => b.name)).toEqual(["Buss 1", "Buss 2"]);
  });

  it("history lists automatic and admin pushes, newest first, 20 per page", async () => {
    const base = Date.now();
    await prisma.pushMessage.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        kind: i % 2 ? ("ADMIN" as const) : ("NEW_TRIP" as const),
        title: `Meddelande ${i}`,
        body: "x",
        audience: "Bortaresor",
        createdAt: new Date(base + i * 1000)
      }))
    });
    const admin = adminCaller();

    const first = await admin.notifications.admin.history({});
    expect(first.items).toHaveLength(20);
    expect(first.items[0]!.title).toBe("Meddelande 24");
    expect(first.items[0]).toMatchObject({ kind: "NEW_TRIP", recipientCount: 0 });
    expect(first.nextCursor).toBe(first.items[19]!.id);

    const second = await admin.notifications.admin.history({ cursor: first.nextCursor! });
    expect(second.items.map((m) => m.title)).toEqual([
      "Meddelande 4",
      "Meddelande 3",
      "Meddelande 2",
      "Meddelande 1",
      "Meddelande 0"
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it("history leaves out visitors' device tests but keeps an admin's own", async () => {
    const { user: admin } = await createUser({ role: Role.ADMIN });
    const base = { kind: "TEST" as const, title: "T", body: "x", audience: "Test" };
    await prisma.pushMessage.create({ data: { ...base, title: "Besökare" } });
    await prisma.pushMessage.create({
      data: { ...base, title: "Admin", sentByUserId: admin.id }
    });

    const { items } = await adminCaller().notifications.admin.history({});

    expect(items.map((m) => m.title)).toEqual(["Admin"]);
  });

  it("says push isn't set up when the private key is missing", async () => {
    const key = env.VAPID_PRIVATE_KEY;
    const admin = adminCaller();
    const device = await createPushDevice();
    (env as { VAPID_PRIVATE_KEY?: string }).VAPID_PRIVATE_KEY = undefined;
    try {
      await expect(
        publicCaller().notifications.sendTest({ endpoint: device.endpoint })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(admin.notifications.admin.send(compose)).rejects.toMatchObject({
        code: "PRECONDITION_FAILED"
      });
    } finally {
      (env as { VAPID_PRIVATE_KEY?: string }).VAPID_PRIVATE_KEY = key;
    }
  });
});
