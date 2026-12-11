import { cancellationsSettled } from "~/server/utils/tripCancellation";

/** Waits for the refunds (and emails) that cancelling a bus or trip runs in the background. */
export const settleCancellations = cancellationsSettled;
