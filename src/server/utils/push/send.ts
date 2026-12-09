import { captureException, captureMessage } from "@sentry/nextjs";
import { createHash } from "node:crypto";
import type { PrismaClient, PushKind } from "~/generated/prisma/client";
import { isDuplicate } from "~/server/utils/isDuplicate";
import { resolveRecipients, type PushAudience } from "./audience";
import { deliver, isPushConfigured, type DeliveryResult } from "./webPush";

export const DEFAULT_TTL_SECONDS = 86_400;
const CONCURRENCY = 20;

export interface SendPushInput {
  kind: PushKind;
  onceKey?: string;
  title: string;
  body: string;
  path?: string;
  audience: PushAudience;
  audienceLabel: string;
  eventId?: string;
  busId?: string;
  sentByUserId?: string;
  ttlSeconds?: number;
  urgency?: "normal" | "high";
}

export interface SendPushResult {
  messageId: string;
  recipientCount: number;
}

/** Pushes still being delivered, so tests can wait for them. */
const deliveries = new Set<Promise<void>>();

/** Resolves once every push started so far has been delivered or has failed. */
export const pushesDelivered = async () => {
  await Promise.all(deliveries);
};

/** Adds where the visit came from, so it shows up in analytics. */
export const withUtm = (path: string, kind: PushKind) => {
  const hash = path.indexOf("#");
  const base = hash === -1 ? path : path.slice(0, hash);
  const fragment = hash === -1 ? "" : path.slice(hash);
  return `${base}${base.includes("?") ? "&" : "?"}utm_source=push&utm_campaign=${kind.toLowerCase()}${fragment}`;
};

/** Web push `Topic` header: 32 URL-safe characters, so a newer push replaces an undelivered one. */
const topicOf = (onceKey: string) =>
  createHash("sha256").update(onceKey).digest("base64url").slice(0, 32);

/**
 * Sends a push to an audience. Returns once the message is recorded and delivery has started;
 * `null` means push isn't configured or the once-only key was already used.
 */
export const sendPush = async (
  prisma: PrismaClient,
  input: SendPushInput
): Promise<SendPushResult | null> => {
  if (!isPushConfigured()) return null;

  // Checked first so the common repeat doesn't make the database log a failed insert
  if (
    input.onceKey &&
    (await prisma.pushMessage.findUnique({
      where: { onceKey: input.onceKey },
      select: { id: true }
    }))
  ) {
    return null;
  }

  const url = input.path ? withUtm(input.path, input.kind) : undefined;
  let message;
  try {
    message = await prisma.pushMessage.create({
      data: {
        kind: input.kind,
        onceKey: input.onceKey,
        title: input.title,
        body: input.body,
        url,
        audience: input.audienceLabel,
        eventId: input.eventId,
        busId: input.busId,
        sentByUserId: input.sentByUserId
      }
    });
  } catch (error) {
    if (isDuplicate(error)) return null;
    throw error;
  }

  let devices;
  try {
    devices = await resolveRecipients(prisma, input.audience);
    await prisma.pushMessage.update({
      where: { id: message.id },
      data: { recipientCount: devices.length }
    });
  } catch (error) {
    // Release the once-only key, so a later call can try again
    await prisma.pushMessage
      .delete({ where: { id: message.id } })
      .catch(() => undefined);
    throw error;
  }

  const payload = {
    title: input.title,
    body: input.body,
    url: url ?? withUtm("/", input.kind),
    tag: input.onceKey ?? message.id,
    kind: input.kind
  };
  const options = {
    ttl: input.ttlSeconds ?? DEFAULT_TTL_SECONDS,
    urgency: input.urgency ?? "normal",
    topic: input.onceKey ? topicOf(input.onceKey) : undefined
  } as const;

  const delivery = (async () => {
    const results: DeliveryResult[] = [];
    const gone: string[] = [];
    const delivered: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < devices.length) {
        const device = devices[next++]!;
        const result = await deliver(device, payload, options);
        results.push(result);
        if (result === "gone") gone.push(device.id);
        if (result === "delivered") delivered.push(device.id);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, devices.length) }, worker)
    );

    if (gone.length)
      await prisma.pushDevice.deleteMany({ where: { id: { in: gone } } });
    if (delivered.length) {
      await prisma.pushDevice.updateMany({
        where: { id: { in: delivered } },
        data: { lastSuccessAt: new Date() }
      });
    }
    const failed = results.filter((r) => r === "failed").length;
    await prisma.pushMessage.update({
      where: { id: message.id },
      data: {
        deliveredCount: delivered.length,
        failedCount: failed,
        finishedAt: new Date()
      }
    });
    if (failed >= 3 && failed / devices.length > 0.05) {
      captureMessage(
        `Push ${message.id} failed for ${failed} of ${devices.length} devices`,
        {
          level: "warning",
          extra: { messageId: message.id, kind: input.kind }
        }
      );
    }
  })().catch((error) => {
    captureException(error, { extra: { messageId: message.id } });
  });
  deliveries.add(delivery);
  void delivery.finally(() => deliveries.delete(delivery));

  return { messageId: message.id, recipientCount: devices.length };
};
