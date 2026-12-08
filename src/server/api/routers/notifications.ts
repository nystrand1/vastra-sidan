import { TRPCError } from "@trpc/server";
import { subHours } from "date-fns";
import { z } from "zod";
import type { PrismaClient, PushDevice } from "~/generated/prisma/client";
import {
  adminProcedure,
  createTRPCRouter,
  publicProcedure,
  userProcedure
} from "~/server/api/trpc";
import { isDuplicate } from "~/server/utils/isDuplicate";
import { resolveRecipients, type PushAudience } from "~/server/utils/push/audience";
import { hashEndpoint } from "~/server/utils/push/endpoint";
import { sendPush } from "~/server/utils/push/send";
import { takeTestPush } from "~/server/utils/push/testLimits";
import { PUSH_TOPICS, TOPIC_LABELS, type PushTopics } from "~/utils/push";
import {
  pushAudienceInputSchema,
  pushComposeSchema,
  pushDeviceSchema,
  pushEndpointSchema,
  pushTopicsUpdateSchema
} from "~/utils/zodSchemas";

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

const notConfigured = () =>
  new TRPCError({
    code: "PRECONDITION_FAILED",
    message: "Pushnotiser är inte inställda på servern."
  });

const HISTORY_PAGE_SIZE = 20;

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
    const endpointHash = hashEndpoint(input.endpoint);
    const upsert = () =>
      ctx.prisma.pushDevice.upsert({
        where: { endpointHash },
        create: { ...data, endpointHash },
        update: data
      });
    const device = await upsert().catch((error: unknown) => {
      // Two requests for a new endpoint raced and the other one created it first
      if (!isDuplicate(error)) throw error;
      return ctx.prisma.pushDevice.update({ where: { endpointHash }, data });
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
    const result = await sendPush(ctx.prisma, {
      kind: "TEST",
      title: "Notiser är på!",
      body: "Så här ser en notis från Västra Sidan ut.",
      path: "/notiser",
      audience: { type: "device", deviceId: device.id },
      audienceLabel: "Test"
    });
    if (!result) throw notConfigured();
  }),
  /** Signing out everywhere: the devices stay subscribed but belong to no account. */
  unlinkMyDevices: userProcedure.mutation(async ({ ctx }) => {
    await ctx.prisma.pushDevice.updateMany({
      where: { userId: ctx.session.user.id },
      data: { userId: null }
    });
  }),
  admin: createTRPCRouter({
    /** Trips an admin can write to: active and not left more than a day ago, with their buses. */
    trips: adminProcedure.query(({ ctx }) =>
      ctx.prisma.vastraEvent.findMany({
        where: { active: true, date: { gt: subHours(new Date(), 24) } },
        orderBy: { date: "asc" },
        select: {
          id: true,
          name: true,
          date: true,
          buses: { select: { id: true, name: true }, orderBy: { name: "asc" } }
        }
      })
    ),
    preview: adminProcedure
      .input(z.object({ audience: pushAudienceInputSchema }))
      .query(async ({ ctx, input }) => {
        const recipients = await resolveRecipients(ctx.prisma, input.audience);
        return { recipientCount: recipients.length };
      }),
    send: adminProcedure.input(pushComposeSchema).mutation(async ({ ctx, input }) => {
      const { audience } = input;
      let audienceLabel: string;
      let target: PushAudience;
      let busId: string | undefined;
      let eventId: string | undefined;
      if (audience.type === "topic") {
        audienceLabel = TOPIC_LABELS[audience.topic].label;
        target = audience;
      } else {
        const event = await ctx.prisma.vastraEvent.findUnique({
          where: { id: audience.eventId },
          select: { id: true, name: true, buses: { select: { id: true, name: true } } }
        });
        const bus = audience.busId
          ? event?.buses.find((candidate) => candidate.id === audience.busId)
          : undefined;
        if (!event || (audience.busId && !bus)) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Resan eller bussen hittades inte" });
        }
        eventId = event.id;
        busId = bus?.id;
        audienceLabel = `Resenärer: ${event.name}${bus ? `, ${bus.name}` : ""}`;
        target = { type: "trip", eventId: event.id, busId };
      }
      const result = await sendPush(ctx.prisma, {
        kind: "ADMIN",
        title: input.title,
        body: input.body,
        path: input.path,
        audience: target,
        audienceLabel,
        eventId,
        busId,
        sentByUserId: ctx.session.user.id,
        urgency: audience.type === "trip" ? "high" : "normal"
      });
      if (!result) throw notConfigured();
      return { recipientCount: result.recipientCount };
    }),
    sendTestToMe: adminProcedure
      .input(pushComposeSchema.omit({ audience: true }))
      .mutation(async ({ ctx, input }) => {
        const result = await sendPush(ctx.prisma, {
          kind: "TEST",
          title: input.title,
          body: input.body,
          path: input.path,
          audience: { type: "user", userId: ctx.session.user.id },
          audienceLabel: "Test",
          sentByUserId: ctx.session.user.id
        });
        if (!result) throw notConfigured();
        return { recipientCount: result.recipientCount };
      }),
    history: adminProcedure
      .input(z.object({ cursor: z.string().optional() }))
      .query(async ({ ctx, input }) => {
        const rows = await ctx.prisma.pushMessage.findMany({
          // A visitor's test of their own device isn't the association's to see
          where: { NOT: { kind: "TEST", sentByUserId: null } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: HISTORY_PAGE_SIZE + 1,
          ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
          select: {
            id: true,
            createdAt: true,
            kind: true,
            title: true,
            body: true,
            url: true,
            audience: true,
            recipientCount: true,
            deliveredCount: true,
            failedCount: true,
            finishedAt: true
          }
        });
        const items = rows.slice(0, HISTORY_PAGE_SIZE);
        return {
          items,
          nextCursor: rows.length > HISTORY_PAGE_SIZE ? items[items.length - 1]!.id : null
        };
      })
  })
});
