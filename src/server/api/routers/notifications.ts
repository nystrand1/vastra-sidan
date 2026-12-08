import { TRPCError } from "@trpc/server";
import type { PrismaClient, PushDevice } from "~/generated/prisma/client";
import { createTRPCRouter, publicProcedure, userProcedure } from "~/server/api/trpc";
import { hashEndpoint } from "~/server/utils/push/endpoint";
import { sendPush } from "~/server/utils/push/send";
import { takeTestPush } from "~/server/utils/push/testLimits";
import { PUSH_TOPICS, type PushTopics } from "~/utils/push";
import { pushDeviceSchema, pushEndpointSchema, pushTopicsUpdateSchema } from "~/utils/zodSchemas";

export const topicsOf = (device: PushDevice): PushTopics =>
  Object.fromEntries(PUSH_TOPICS.map((topic) => [topic, device[topic]])) as PushTopics;

const findDevice = async (prisma: PrismaClient, endpoint: string) => {
  const device = await prisma.pushDevice.findUnique({
    where: { endpointHash: hashEndpoint(endpoint) }
  });
  if (!device) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Enheten hittades inte" });
  }
  return device;
};

export const notificationsRouter = createTRPCRouter({
  /** Registers the browser, or refreshes it, and links it to whoever is signed in (or no one). */
  syncDevice: publicProcedure.input(pushDeviceSchema).mutation(async ({ ctx, input }) => {
    const data = {
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: input.userAgent ?? null,
      userId: ctx.session?.user.id ?? null
    };
    const device = await ctx.prisma.pushDevice.upsert({
      where: { endpointHash: hashEndpoint(input.endpoint) },
      create: { ...data, endpointHash: hashEndpoint(input.endpoint) },
      update: data
    });
    return { topics: topicsOf(device) };
  }),
  updateTopics: publicProcedure.input(pushTopicsUpdateSchema).mutation(async ({ ctx, input }) => {
    const device = await findDevice(ctx.prisma, input.endpoint);
    const updated = await ctx.prisma.pushDevice.update({
      where: { id: device.id },
      data: input.topics
    });
    return { topics: topicsOf(updated) };
  }),
  unsubscribe: publicProcedure.input(pushEndpointSchema).mutation(async ({ ctx, input }) => {
    await ctx.prisma.pushDevice.deleteMany({
      where: { endpointHash: hashEndpoint(input.endpoint) }
    });
  }),
  sendTest: publicProcedure.input(pushEndpointSchema).mutation(async ({ ctx, input }) => {
    const device = await findDevice(ctx.prisma, input.endpoint);
    if (!takeTestPush(device.id)) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "Du har skickat för många testnotiser. Försök igen om en stund."
      });
    }
    await sendPush(ctx.prisma, {
      kind: "TEST",
      title: "Notiser är på!",
      body: "Så här ser en notis från Västra Sidan ut.",
      path: "/notiser",
      audience: { type: "device", deviceId: device.id },
      audienceLabel: "Test"
    });
  }),
  /** Signing out everywhere: the devices stay subscribed but belong to no account. */
  unlinkMyDevices: userProcedure.mutation(async ({ ctx }) => {
    await ctx.prisma.pushDevice.updateMany({
      where: { userId: ctx.session.user.id },
      data: { userId: null }
    });
  })
});
