import { captureMessage } from "@sentry/nextjs";
import { describe, expect, it, vi } from "vitest";
import { sendPush, withUtm, type SendPushInput } from "~/server/utils/push/send";
import { prisma } from "../helpers/db";
import { createPushDevice, createUser } from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests, pushServiceResponds } from "../mocks/pushService";

const topicPush = (overrides: Partial<SendPushInput> = {}): SendPushInput => ({
  kind: "NEW_TRIP",
  onceKey: "new-trip:1",
  title: "T",
  body: "B",
  path: "/bortaresor/1",
  audience: { type: "topic", topic: "awayGames" },
  audienceLabel: "Bortaresor",
  ...overrides
});

describe("sending a push", () => {
  it("sends to every device following the topic, and only those", async () => {
    const a = await createPushDevice();
    await createPushDevice({ topics: { awayGames: false } });
    const c = await createPushDevice({ host: "apple" });

    const result = await sendPush(prisma, topicPush());
    await settlePushes();

    expect(result?.recipientCount).toBe(2);
    const requests = getPushRequests();
    expect(requests.map((r) => r.endpoint).sort()).toEqual(
      [a.endpoint, c.endpoint].sort()
    );
    expect(requests.every((r) => r.vapid)).toBe(true);
    const message = await prisma.pushMessage.findUniqueOrThrow({
      where: { id: result!.messageId }
    });
    expect(message).toMatchObject({
      deliveredCount: 2,
      failedCount: 0,
      url: "/bortaresor/1?utm_source=push&utm_campaign=new_trip"
    });
    expect(message.finishedAt).not.toBeNull();
  });

  it("never sends the same once-only push twice, even at the same time", async () => {
    await createPushDevice();
    await createPushDevice();

    const results = await Promise.all([
      sendPush(prisma, topicPush()),
      sendPush(prisma, topicPush())
    ]);
    await settlePushes();

    expect(results.filter((r) => r !== null)).toHaveLength(1);
    expect(await prisma.pushMessage.count()).toBe(1);
    expect(getPushRequests()).toHaveLength(2);
  });

  it("forgets a device whose push service says it's gone", async () => {
    const device = await createPushDevice();
    pushServiceResponds(device.endpoint, 410);

    const result = await sendPush(prisma, topicPush());
    await settlePushes();

    expect(await prisma.pushDevice.count({ where: { id: device.id } })).toBe(0);
    const message = await prisma.pushMessage.findUniqueOrThrow({
      where: { id: result!.messageId }
    });
    expect(message).toMatchObject({ deliveredCount: 0, failedCount: 0 });
  });

  it("counts other failures and tells Sentry once", async () => {
    const devices = await Promise.all(
      [1, 2, 3, 4].map(() => createPushDevice())
    );
    for (const device of devices.slice(0, 3))
      pushServiceResponds(device.endpoint, 500);

    const result = await sendPush(prisma, topicPush());
    await settlePushes();

    const message = await prisma.pushMessage.findUniqueOrThrow({
      where: { id: result!.messageId }
    });
    expect(message).toMatchObject({ failedCount: 3, deliveredCount: 1 });
    expect(vi.mocked(captureMessage)).toHaveBeenCalledTimes(1);
    expect(await prisma.pushDevice.count()).toBe(4);
  });

  it("sets TTL, urgency and a short topic for a once-only push", async () => {
    await createPushDevice();
    await sendPush(
      prisma,
      topicPush({
        ttlSeconds: 3600,
        urgency: "high",
        onceKey: "cancel-reminder:1"
      })
    );
    await settlePushes();
    const [request] = getPushRequests();
    expect(request).toMatchObject({ ttl: 3600, urgency: "high" });
    expect(request?.topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  });

  it("uses a day's TTL, normal urgency and no topic by default", async () => {
    await createPushDevice();
    await sendPush(prisma, topicPush({ kind: "ADMIN", onceKey: undefined }));
    await settlePushes();
    expect(getPushRequests()[0]).toMatchObject({
      ttl: 86_400,
      urgency: "normal",
      topic: null
    });
  });

  it("reaches all of a user's devices whatever their topics", async () => {
    const { user } = await createUser();
    const off = {
      awayGames: false,
      news: false,
      chronicles: false,
      announcements: false,
      myTrips: false
    };
    const device = await createPushDevice({ userId: user.id, topics: off });

    const result = await sendPush(
      prisma,
      topicPush({
        audience: { type: "user", userId: user.id },
        kind: "TEST",
        onceKey: undefined
      })
    );
    await settlePushes();

    expect(result?.recipientCount).toBe(1);
    expect(getPushRequests().map((r) => r.endpoint)).toEqual([device.endpoint]);
  });

  it("stamps lastSuccessAt on delivery", async () => {
    const device = await createPushDevice();
    await sendPush(prisma, topicPush());
    await settlePushes();
    const after = await prisma.pushDevice.findUniqueOrThrow({
      where: { id: device.id }
    });
    expect(after.lastSuccessAt).not.toBeNull();
  });

  it("releases the once-only key when finding recipients fails", async () => {
    await createPushDevice();
    const spy = vi
      .spyOn(prisma.pushDevice, "findMany")
      .mockRejectedValueOnce(new Error("database went away"));

    await expect(sendPush(prisma, topicPush())).rejects.toThrow(
      "database went away"
    );
    spy.mockRestore();
    expect(await prisma.pushMessage.count()).toBe(0);

    const retry = await sendPush(prisma, topicPush());
    await settlePushes();
    expect(retry?.recipientCount).toBe(1);
    expect(await prisma.pushMessage.count()).toBe(1);
    expect(getPushRequests()).toHaveLength(1);
  });

  it("doesn't try to insert a once-only push that was already sent", async () => {
    await createPushDevice();
    await sendPush(prisma, topicPush());
    await settlePushes();
    const create = vi.spyOn(prisma.pushMessage, "create");

    expect(await sendPush(prisma, topicPush())).toBeNull();

    expect(create).not.toHaveBeenCalled();
    create.mockRestore();
  });
});

describe("withUtm", () => {
  it("puts the query before a fragment", () => {
    expect(withUtm("/nyheter/x#kommentarer", "NEWS")).toBe(
      "/nyheter/x?utm_source=push&utm_campaign=news#kommentarer"
    );
    expect(withUtm("/nyheter?x=1#a", "NEWS")).toBe(
      "/nyheter?x=1&utm_source=push&utm_campaign=news#a"
    );
    expect(withUtm("/nyheter", "NEWS")).toBe("/nyheter?utm_source=push&utm_campaign=news");
  });
});
