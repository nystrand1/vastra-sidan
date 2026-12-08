import { useRouter } from "next/router";
import { useEffect, useSyncExternalStore } from "react";
import toast from "react-hot-toast";
import { dismissNotificationsBanner } from "~/components/common/AccountBanner";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "~/components/ui/dialog";
import { usePushNotifications, usePushStatus } from "~/hooks/usePushNotifications";
import { featureFlags } from "~/utils/featureFlags";
import { isStandalone } from "~/utils/pushClient";

const DISMISSED_KEY = "vss-app-prompt-dismissed:notifications";
/** /notiser has the same button on the page */
const HIDDEN_ON = ["/notiser"];

// Storage can be missing or throw (private mode, blocked site data): then it counts as not dismissed.
const isDismissed = () => {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
};

// Dismissed this page view, in case storage refused the write
let dismissedNow = false;
const listeners = new Set<() => void>();

const dismiss = () => {
  dismissedNow = true;
  try {
    window.localStorage.setItem(DISMISSED_KEY, new Date().toISOString());
  } catch {
    // Asked again next time the app opens
  }
  listeners.forEach((notify) => notify());
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};

// Whether it's the installed app doesn't change while it runs
const subscribeToNothing = () => () => undefined;

const PromptDialog = ({ onClose }: { onClose: () => void }) => {
  const push = usePushNotifications();

  useEffect(() => {
    if (push.subscribed) {
      dismissNotificationsBanner();
      toast.success("Notiser är på!");
      onClose();
    } else if (push.permission === "denied") {
      onClose();
    }
  }, [push.subscribed, push.permission, onClose]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Slå på notiser</DialogTitle>
          <DialogDescription>
            Få en notis när en ny bortaresa släpps, när det sätts in en extrabuss och när det händer något i
            föreningen.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Inte nu
          </Button>
          <Button disabled={push.busy} onClick={() => void push.enable()}>
            Slå på notiser
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/**
 * In the installed app (opened from the home screen), offers notifications once, the first time it opens without
 * them: on an iPhone the app is the only place they work, so this saves finding /notiser again after installing.
 * "Inte nu" is remembered in the app.
 */
export const InstalledAppPrompt = () => {
  const { route } = useRouter();
  // On the server, and while hydrating, as not installed and dismissed: nothing to show
  const installed = useSyncExternalStore(subscribeToNothing, isStandalone, () => false);
  const dismissed = useSyncExternalStore(subscribe, () => dismissedNow || isDismissed(), () => true);

  const enabled =
    featureFlags.ENABLE_NOTIFICATIONS &&
    installed &&
    !dismissed &&
    !route.startsWith("/admin") &&
    !HIDDEN_ON.includes(route);
  const status = usePushStatus(enabled);

  if (!enabled || status.support !== "supported" || status.permission !== "default" || status.subscribed) {
    return null;
  }
  return <PromptDialog onClose={dismiss} />;
};
