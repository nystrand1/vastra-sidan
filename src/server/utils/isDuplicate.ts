import { Prisma } from "~/generated/prisma/client";

/** Whether a write failed on a unique constraint (Prisma's P2002). */
export const isDuplicate = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
