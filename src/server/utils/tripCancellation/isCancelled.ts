/** Shown when someone tries to book, change, transfer or cancel a seat on a cancelled bus. */
export const BUS_CANCELLED_MESSAGE = "Bussen är inställd";

/** Whether a bus is cancelled: on its own ("Ställ in bussen"), or with its whole trip ("Ställ in resa"). */
export const isBusCancelled = (
  bus: { cancelledAt: Date | null } | null,
  event: { cancelledAt: Date | null }
): boolean => !!bus?.cancelledAt || !!event.cancelledAt;
