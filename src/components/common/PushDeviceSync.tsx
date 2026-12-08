import { useEffect } from "react";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { currentSubscription, pushSupport, registerServiceWorker, toDeviceInput } from "~/utils/pushClient";

// The user id last synced in this tab ("anon" when signed out).
let lastSynced: string | null = null;

/**
 * Registers the service worker and keeps this device's push subscription linked to whoever is
 * signed in. Never asks for permission: that only happens from a click elsewhere.
 */
const PushDeviceSync = () => {
  const { user, isPending } = useAppSession();
  const { mutateAsync: syncDevice } = api.notifications.syncDevice.useMutation();
  const userId = user?.id ?? "anon";

  useEffect(() => {
    if (pushSupport() === "supported") void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (isPending || lastSynced === userId || pushSupport() !== "supported") return;
    if (Notification.permission !== "granted") return;
    let cancelled = false;
    void (async () => {
      try {
        const subscription = await currentSubscription();
        if (!subscription || cancelled) return;
        await syncDevice(toDeviceInput(subscription));
        lastSynced = userId;
      } catch {
        // Ignored: the next user change or page load tries again.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isPending, userId, syncDevice]);

  return null;
};

export default PushDeviceSync;
