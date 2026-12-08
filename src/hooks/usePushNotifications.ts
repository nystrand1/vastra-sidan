import { TRPCClientError } from "@trpc/client";
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { type AppRouter } from "~/server/api/root";
import { api } from "~/utils/api";
import { type PushTopic, type PushTopics } from "~/utils/push";
import { currentSubscription, pushSupport, subscribeThisDevice, toDeviceInput, type PushSupport } from "~/utils/pushClient";

const GENERIC_ERROR = "Något gick fel!";

type PushStatus = {
  support: PushSupport | "loading";
  permission: NotificationPermission | null;
  subscribed: boolean;
};

const LOADING: PushStatus = { support: "loading", permission: null, subscribed: false };

/**
 * Whether this device can and does get notifications, read from the browser only (no server call, no toasts),
 * for places that show on many pages. Does nothing and stays "loading" while `enabled` is false.
 */
export const usePushStatus = (enabled: boolean) => {
  const [status, setStatus] = useState<PushStatus>(LOADING);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      const support = pushSupport();
      let permission: NotificationPermission | null = null;
      let subscribed = false;
      if (support === "supported") {
        permission = Notification.permission;
        try {
          subscribed = permission === "granted" && !!(await currentSubscription());
        } catch {
          // Treated as not subscribed
        }
      }
      if (!cancelled) setStatus({ support, permission, subscribed });
    };
    void load();
    return () => {
      cancelled = true;
      // Back to loading, so a re-enabled banner never shows what was read last time
      setStatus(LOADING);
    };
  }, [enabled]);

  return status;
};

export const usePushNotifications = () => {
  const [support, setSupport] = useState<PushSupport | "loading">("loading");
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [topics, setTopics] = useState<PushTopics | null>(null);
  // Busy until the device state has loaded, so no action can start before it
  const [busy, setBusy] = useState(true);
  const { mutateAsync: syncDevice } = api.notifications.syncDevice.useMutation();
  const { mutateAsync: updateTopics } = api.notifications.updateTopics.useMutation();
  const { mutateAsync: unsubscribe } = api.notifications.unsubscribe.useMutation();
  const { mutateAsync: sendTestPush } = api.notifications.sendTest.useMutation();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const result = pushSupport();
        setSupport(result);
        if (result !== "supported") return;
        setPermission(Notification.permission);
        if (Notification.permission !== "granted") return;
        const subscription = await currentSubscription();
        if (!subscription) return;
        const device = await syncDevice(toDeviceInput(subscription));
        if (cancelled) return;
        setSubscribed(true);
        setTopics(device.topics);
      } catch {
        if (!cancelled) toast.error(GENERIC_ERROR);
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // syncDevice is stable; this runs once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Runs an action with `busy` set; an unexpected error shows the generic toast. */
  const run = useCallback(async (action: () => Promise<void>, onError?: (error: unknown) => boolean) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (!onError?.(error)) toast.error(GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }, []);

  /** Asks for permission, so only call it from a click. */
  const enable = () =>
    run(
      async () => {
        const subscription = await subscribeThisDevice();
        const device = await syncDevice(toDeviceInput(subscription));
        setPermission("granted");
        setSubscribed(true);
        setTopics(device.topics);
      },
      (error) => {
        if (error instanceof Error && error.message === "denied") {
          setPermission("denied");
          return true;
        }
        return false;
      }
    );

  const disable = () =>
    run(async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        await unsubscribe({ endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setSubscribed(false);
      setTopics(null);
    });

  const setTopic = (topic: PushTopic, on: boolean) =>
    run(async () => {
      const subscription = await currentSubscription();
      if (!subscription) throw new Error("no subscription");
      const device = await updateTopics({ endpoint: subscription.endpoint, topics: { [topic]: on } });
      setTopics(device.topics);
    });

  const sendTest = () =>
    run(
      async () => {
        const subscription = await currentSubscription();
        if (!subscription) throw new Error("no subscription");
        await sendTestPush({ endpoint: subscription.endpoint });
        toast.success("Testnotis skickad!");
      },
      (error) => {
        if (error instanceof TRPCClientError && (error as TRPCClientError<AppRouter>).data?.code === "TOO_MANY_REQUESTS") {
          toast.error(error.message);
          return true;
        }
        return false;
      }
    );

  return { support, permission, subscribed, topics, busy, enable, disable, setTopic, sendTest };
};
