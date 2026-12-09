import { createECDH, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashEndpoint } from "~/server/utils/push/endpoint";
import { publicCaller, userCaller } from "../helpers/caller";
import { prisma } from "../helpers/db";
import { createPushDevice, createUser } from "../helpers/factories";
import { settlePushes } from "../helpers/push";
import { getPushRequests } from "../mocks/pushService";

let counter = 0;
const deviceInput = (endpoint = `https://fcm.googleapis.com/fcm/send/new-${++counter}`) => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint,
    keys: {
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url")
    },
    userAgent: "Vitest"
  };
};

const asUser = (user: { id: string; email: string }) =>
  userCaller({ id: user.id, email: user.email });

describe("push devices", () => {
  it("stores a new device with every topic on, not linked to anyone", async () => {
    const input = deviceInput();
    const { topics } = await publicCaller().notifications.syncDevice(input);

    expect(topics).toEqual({
      awayGames: true,
      news: true,
      chronicles: true,
      announcements: true,
      myTrips: true
    });
    const device = await prisma.pushDevice.findUniqueOrThrow({
      where: { endpointHash: hashEndpoint(input.endpoint) }
    });
    expect(device).toMatchObject({
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userId: null,
      userAgent: "Vitest"
    });
  });

  it("links the device to whoever is signed in, and unlinks it after sign-out", async () => {
    const { user } = await createUser();
    const { user: other } = await createUser();
    const input = deviceInput();
    const where = { endpointHash: hashEndpoint(input.endpoint) };

    await asUser(user).notifications.syncDevice(input);
    expect((await prisma.pushDevice.findUniqueOrThrow({ where })).userId).toBe(user.id);

    await asUser(other).notifications.syncDevice(input);
    expect((await prisma.pushDevice.findUniqueOrThrow({ where })).userId).toBe(other.id);

    await publicCaller().notifications.syncDevice(input);
    expect((await prisma.pushDevice.findUniqueOrThrow({ where })).userId).toBeNull();
    expect(await prisma.pushDevice.count()).toBe(1);
  });

  it("refuses addresses that aren't a browser push service", async () => {
    await expect(
      publicCaller().notifications.syncDevice(deviceInput("https://example.com/push"))
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await prisma.pushDevice.count()).toBe(0);
  });

  it("refuses keys and addresses longer than the columns hold", async () => {
    const long = deviceInput();
    await expect(
      publicCaller().notifications.syncDevice({
        ...long,
        keys: { ...long.keys, p256dh: "a".repeat(192) }
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      publicCaller().notifications.syncDevice(
        deviceInput(`https://fcm.googleapis.com/fcm/send/${"a".repeat(2048)}`)
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await prisma.pushDevice.count()).toBe(0);
  });

  it("refuses keys of the wrong length", async () => {
    const input = deviceInput();
    const short = randomBytes(10).toString("base64url");
    await expect(
      publicCaller().notifications.syncDevice({ ...input, keys: { ...input.keys, p256dh: short } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      publicCaller().notifications.syncDevice({ ...input, keys: { ...input.keys, auth: short } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(await prisma.pushDevice.count()).toBe(0);
  });

  it("survives two requests registering the same new address at once", async () => {
    const input = deviceInput();
    await Promise.all([
      publicCaller().notifications.syncDevice(input),
      publicCaller().notifications.syncDevice(input)
    ]);
    expect(await prisma.pushDevice.count()).toBe(1);
  });

  it("changes only the topics it's given", async () => {
    const input = deviceInput();
    await publicCaller().notifications.syncDevice(input);

    const { topics } = await publicCaller().notifications.updateTopics({
      endpoint: input.endpoint,
      topics: { news: false }
    });

    expect(topics).toEqual({
      awayGames: true,
      news: false,
      chronicles: true,
      announcements: true,
      myTrips: true
    });
  });

  it("doesn't change topics of a device it doesn't know", async () => {
    await expect(
      publicCaller().notifications.updateTopics({
        endpoint: "https://fcm.googleapis.com/fcm/send/unknown",
        topics: { news: false }
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("turning notifications off removes the device", async () => {
    const input = deviceInput();
    await publicCaller().notifications.syncDevice(input);

    await publicCaller().notifications.unsubscribe({ endpoint: input.endpoint });
    expect(await prisma.pushDevice.count()).toBe(0);

    await expect(
      publicCaller().notifications.unsubscribe({ endpoint: input.endpoint })
    ).resolves.toBeUndefined();
  });

  it("sends a test push to that device only, three times in ten minutes at most", async () => {
    const input = deviceInput();
    await publicCaller().notifications.syncDevice(input);
    await createPushDevice();
    const caller = publicCaller();

    for (let i = 0; i < 3; i++) {
      await caller.notifications.sendTest({ endpoint: input.endpoint });
    }
    await expect(
      caller.notifications.sendTest({ endpoint: input.endpoint })
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

    await settlePushes();
    const requests = getPushRequests();
    expect(requests).toHaveLength(3);
    expect(requests.every((r) => r.endpoint === input.endpoint)).toBe(true);
    const message = await prisma.pushMessage.findFirstOrThrow();
    expect(message).toMatchObject({
      kind: "TEST",
      title: "Notiser är på!",
      body: "Så här ser en notis från Västra Sidan ut."
    });
  });

  it("doesn't send a test push to a device it doesn't know", async () => {
    await expect(
      publicCaller().notifications.sendTest({
        endpoint: "https://fcm.googleapis.com/fcm/send/unknown"
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("signing out everywhere unlinks every device of that user only", async () => {
    const { user } = await createUser();
    const { user: other } = await createUser();
    await createPushDevice({ userId: user.id });
    await createPushDevice({ userId: user.id });
    const theirs = await createPushDevice({ userId: other.id });

    await asUser(user).notifications.unlinkMyDevices();

    const devices = await prisma.pushDevice.findMany();
    expect(devices).toHaveLength(3);
    expect(devices.filter((d) => d.userId === user.id)).toHaveLength(0);
    expect(devices.find((d) => d.id === theirs.id)?.userId).toBe(other.id);
  });

  it("requires sign-in to unlink devices", async () => {
    await expect(publicCaller().notifications.unlinkMyDevices()).rejects.toMatchObject({
      code: "UNAUTHORIZED"
    });
  });

  it("deleting the account unlinks the user's devices but keeps them subscribed", async () => {
    const { user } = await createUser();
    const device = await createPushDevice({ userId: user.id });

    await asUser(user).user.deleteAccount();

    const after = await prisma.pushDevice.findUniqueOrThrow({ where: { id: device.id } });
    expect(after.userId).toBeNull();
  });
});

