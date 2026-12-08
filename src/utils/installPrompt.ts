import { useSyncExternalStore } from "react";

/** The install event of Chrome, Edge and Samsung Internet; not in the DOM types. Safari and Firefox don't send it. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Listening from when the app's code loads: the browser sends the event once per page load, whenever it decides
// the site can be installed (and never once it is).
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Our "Installera appen" button instead of the browser's own banner
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether the browser offers to install the app, and `install` to open its install dialog (from a click). */
export const useInstallPrompt = () => {
  const canInstall = useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false
  );
  const install = async () => {
    const event = deferred;
    if (!event) return;
    // An event opens the dialog only once; the browser sends a new one later if this one is turned down
    deferred = null;
    notify();
    await event.prompt();
  };
  return { canInstall, install };
};
