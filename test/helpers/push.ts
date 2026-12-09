import { pushesDelivered } from "~/server/utils/push/send";

/** Waits for the pushes sent in the background so far, so a test can check what went out. */
export const settlePushes = pushesDelivered;
