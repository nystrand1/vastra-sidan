import Link from "next/link";
import { useRouter } from "next/router";
import { type ReactNode, useSyncExternalStore } from "react";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";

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

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
};

/** Hidden on the server and while hydrating (no localStorage there), then whatever storage says. */
const useDismissed = (key: string | undefined) =>
  useSyncExternalStore(
    subscribe,
    () => !key || dismissedNow.has(key) || isDismissed(key),
    () => true
  );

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
 * Directly under the nav bar: signed out, a prompt to sign in or create an account; signed in, a link to this
 * year's rewind once it's open. Each stays away once dismissed (in this browser).
 */
export const AccountBanner = () => {
  const { route } = useRouter();
  const { user, isPending } = useAppSession();
  const { data: rewinds } = api.user.getAvailableRewinds.useQuery(undefined, {
    enabled: featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_REWIND && !!user
  });
  const content = ((): BannerContent | null => {
    if (route.startsWith("/admin") || isPending) return null;
    if (!user) {
      if (!advertisesAccounts || SIGN_IN_ROUTES.includes(route)) return null;
      return {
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
      };
    }
    const newest = rewinds?.[0];
    if (!newest || route.startsWith("/aret-som-gatt")) return null;
    return {
      key: rewindKey(newest.sport, newest.period),
      text: (
        <>
          Nyfiken på ditt år med Västra Sidan? Se din rewind{" "}
          <Link prefetch={false} href="/aret-som-gatt" className={inlineLinkClass}>
            här
          </Link>
        </>
      )
    };
  })();

  const dismissed = useDismissed(content?.key);
  if (!content || dismissed) return null;

  return (
    <div
      ref={trackHeight}
      role="region"
      aria-label="Ditt konto"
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
