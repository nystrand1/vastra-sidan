import { type z } from "zod";
import { env } from "~/env.mjs";
import { type pushDeviceSchema } from "~/utils/zodSchemas";

export type PushDeviceInput = z.infer<typeof pushDeviceSchema>;
export type PushSupport = "supported" | "ios-needs-install" | "unsupported";

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPadOS 13+ reports itself as a Mac
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Opened as the installed app (from the home screen), not in a browser tab. */
export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * A social app's built-in browser (Instagram, Facebook, Messenger, Snapchat, TikTok and so on), which can't add a
 * page to the home screen.
 */
export const isInAppBrowser = () =>
  /FBAN|FBAV|FB_IAB|Instagram|Snapchat|LinkedInApp|BytedanceWebview|musical_ly|TikTok|Line\//.test(navigator.userAgent);

export const pushSupport = (): PushSupport => {
  if (typeof window === "undefined" || !env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return "unsupported";
  if (isIos() && !isStandalone()) return "ios-needs-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  return "supported";
};

export const registerServiceWorker = async (): Promise<ServiceWorkerRegistration | null> => {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
};

export const currentSubscription = async (): Promise<PushSubscription | null> => {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
};

const urlBase64ToUint8Array = (value: string): Uint8Array<ArrayBuffer> => {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

/** Asks for permission, so only call it from a click. */
export const subscribeThisDevice = async (): Promise<PushSubscription> => {
  const key = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) throw new Error("unsupported");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("denied");
  const registration = await navigator.serviceWorker.ready;
  return (
    (await registration.pushManager.getSubscription()) ??
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) })
  );
};

export const toDeviceInput = (subscription: PushSubscription): PushDeviceInput => {
  const json = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
    userAgent: navigator.userAgent.slice(0, 500)
  };
};
