import { type SiriusMatch } from "~/generated/prisma/client";

/** A Sirius match as a source reports it, before it is stored. */
export type SiriusMatchInput = Omit<SiriusMatch, "id" | "createdAt" | "updatedAt" | "missingFromSourceSince">;
