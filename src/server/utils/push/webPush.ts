import { sendNotification, WebPushError } from "web-push";
import { env } from "~/env.mjs";
import type { PushDevice, PushKind } from "~/generated/prisma/client";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  kind: PushKind;
}

export type DeliveryResult = "delivered" | "gone" | "failed";

export const isPushConfigured = () =>
  Boolean(env.VAPID_PRIVATE_KEY && env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);

/** Sends one push to one device. "gone" means the push service no longer knows the device. */
export const deliver = async (
  device: Pick<PushDevice, "endpoint" | "p256dh" | "auth">,
  payload: PushPayload,
  options: { ttl: number; urgency: "normal" | "high"; topic?: string }
): Promise<DeliveryResult> => {
  if (!env.VAPID_PRIVATE_KEY || !env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
    return "failed";
  try {
    await sendNotification(
      {
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth }
      },
      JSON.stringify(payload),
      {
        TTL: options.ttl,
        urgency: options.urgency,
        topic: options.topic,
        timeout: 10_000,
        vapidDetails: {
          subject: env.VAPID_SUBJECT,
          publicKey: env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
          privateKey: env.VAPID_PRIVATE_KEY
        }
      }
    );
    return "delivered";
  } catch (error) {
    const status =
      error instanceof WebPushError
        ? error.statusCode
        : (error as { statusCode?: number })?.statusCode;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
};
