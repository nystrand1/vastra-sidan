import Link from "next/link";
import { useRouter } from "next/router";
import { type ReactNode, useSyncExternalStore } from "react";
import { usePushStatus } from "~/hooks/usePushNotifications";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";

const NOTIFICATIONS_KEY = "vss-banner-dismissed:notifications";
const NOTIFICATION_ROUTES = ["/", "/bortaresor"];
const SIGN_IN_KEY = "vss-banner-dismissed:sign-in";
/** Per rewind, so next year's rewind is announced again even if this one was dismissed. */
const rewindKey = (sport: string, period: string) => `vss-banner-dismissed:rewind:${sport}-${period}`;

// Storage can be missing or throw (private mode, blocked site data): then the banner just shows.
const isDismissed = (key: string) => {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

// Banners dismissed this page view, in case storage refused the write
const dismissedNow = new Set<string>();
const listeners = new Set<() => void>();

const dismiss = (key: string) => {
  dismissedNow.add(key);
  try {
    window.localStorage.setItem(key, new Date().toISOString());
  } catch {
    // Hidden for this page view only
  }
  listeners.forEach((notify) => notify());
};

/** Hides the notifications banner for good, e.g. once notifications are turned on somewhere else on the page. */
export const dismissNotificationsBanner = () => dismiss(NOTIFICATIONS_KEY);

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
};

/**
 * The first of `keys` that isn't dismissed, or null. Null on the server and while hydrating (no localStorage
 * there), then whatever storage says. The snapshot is a string, so it's stable between renders.
 */
const useFirstVisible = (keys: string[]) => {
  const joined = keys.join("\n");
  return useSyncExternalStore(
    subscribe,
    () => (joined ? joined.split("\n") : []).find((key) => !dismissedNow.has(key) && !isDismissed(key)) ?? null,
    () => null
  );
};

const advertisesAccounts = featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_ACCOUNT_LINKS;
const SIGN_IN_ROUTES = ["/loggain", "/skapakonto"];

interface BannerContent {
  key: string;
  text: ReactNode;
}

const inlineLinkClass = "font-semibold underline underline-offset-2 hover:text-gray-200";

/** The banner sits in the fixed nav; the page is pushed down by its height through this variable. */
const HEIGHT_VAR = "--account-banner-h";

const trackHeight = (el: HTMLDivElement) => {
  const root = document.documentElement;
  const observer = new ResizeObserver(() => root.style.setProperty(HEIGHT_VAR, `${el.offsetHeight}px`));
  observer.observe(el);
  return () => {
    observer.disconnect();
    root.style.removeProperty(HEIGHT_VAR);
  };
};

/** Space for the banner at the top of the page, so it doesn't cover the content. */
export const AccountBannerSpacer = () => <div aria-hidden className="h-[var(--account-banner-h,0px)]" />;

/**
 * Directly under the nav bar, the first banner not dismissed (in this browser): a prompt to turn on notifications
 * (home and trips pages), then signed out a prompt to sign in or create an account, or signed in a link to this
 * year's rewind once it's open.
 */
export const AccountBanner = () => {
  const { route } = useRouter();
  const { user, isPending } = useAppSession();
  const { data: rewinds } = api.user.getAvailableRewinds.useQuery(undefined, {
    enabled: featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_REWIND && !!user
  });
  const onNotificationRoute = NOTIFICATION_ROUTES.includes(route);
  const push = usePushStatus(featureFlags.ENABLE_NOTIFICATIONS && onNotificationRoute);

  const candidates = ((): BannerContent[] => {
    if (route.startsWith("/admin") || isPending) return [];
    const result: BannerContent[] = [];
    if (featureFlags.ENABLE_NOTIFICATIONS && onNotificationRoute) {
      // Nothing until the device state is known, so a subscribed visitor never sees this flash by
      if (push.support === "loading") return [];
      if (
        (push.support === "supported" || push.support === "ios-needs-install") &&
        push.permission !== "denied" &&
        !push.subscribed
      ) {
        result.push({
          key: NOTIFICATIONS_KEY,
          text: (
            <>
              Få en notis när nästa bortaresa släpps –{" "}
              <Link prefetch={false} href="/notiser" className={inlineLinkClass}>
                Slå på notiser
              </Link>
            </>
          )
        });
      }
    }
    if (!user) {
      if (!advertisesAccounts || SIGN_IN_ROUTES.includes(route)) return result;
      result.push({
        key: SIGN_IN_KEY,
        // /loggain also creates the account for a new email, and links to /skapakonto
        text: (
          <>
            <Link prefetch={false} href="/loggain" className={inlineLinkClass}>
              Skapa/logga in
            </Link>{" "}
            på ditt konto för att hantera ditt medlemskap och bokningar, samt se årets rewind.
          </>
        )
      });
      return result;
    }
    const newest = rewinds?.[0];
    if (!newest || route.startsWith("/aret-som-gatt")) return result;
    result.push({
      key: rewindKey(newest.sport, newest.period),
      text: (
        <>
          Nyfiken på ditt år med Västra Sidan? Se din rewind{" "}
          <Link prefetch={false} href="/aret-som-gatt" className={inlineLinkClass}>
            här
          </Link>
        </>
      )
    });
    return result;
  })();

  const visibleKey = useFirstVisible(candidates.map((candidate) => candidate.key));
  const content = candidates.find((candidate) => candidate.key === visibleKey);
  if (!content) return null;

  return (
    <div
      ref={trackHeight}
      role="region"
      aria-label="Meddelande"
      className="w-full border-t border-blue-800 bg-blue-900 text-sm text-white"
    >
      <div className="mx-auto flex max-w-screen-xl items-start gap-3 px-4 py-3">
        <p className="flex-1">{content.text}</p>
        <button
          type="button"
          onClick={() => dismiss(content.key)}
          aria-label="Stäng"
          className="-m-1 rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
        >
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>
    </div>
  );
};
