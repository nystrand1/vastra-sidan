import type { PrismaClient, PushDevice } from "~/generated/prisma/client";
import type { PushTopic } from "~/utils/push";

export type PushAudience =
  | { type: "topic"; topic: PushTopic }
  | { type: "trip"; eventId: string; busId?: string }
  | { type: "user"; userId: string }
  | { type: "device"; deviceId: string };

/** The devices an audience reaches. A user's own devices get the push whatever their topics. */
export const resolveRecipients = async (
  prisma: PrismaClient,
  audience: PushAudience
): Promise<PushDevice[]> => {
  switch (audience.type) {
    case "topic":
      return prisma.pushDevice.findMany({ where: { [audience.topic]: true } });
    case "user":
      return prisma.pushDevice.findMany({ where: { userId: audience.userId } });
    case "device":
      return prisma.pushDevice.findMany({ where: { id: audience.deviceId } });
    case "trip":
      throw new Error("not implemented");
  }
};
