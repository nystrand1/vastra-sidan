import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/router";
import { useRef, useState } from "react";
import { Role } from "~/generated/prisma/browser";
import { useClickOutside } from "~/hooks/useClickOutside";
import { type AppSession } from "~/utils/appSession";
import { authClient, useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import { useInstallPrompt } from "~/utils/installPrompt";
import { Button } from "../ui/button";
import { AccountBanner } from "~/components/common/AccountBanner";

type NavLink = { href: string; label: string; external?: boolean; show?: boolean };

const visible = (links: NavLink[]) => links.filter((link) => link.show !== false);

/** Always inline on desktop. */
const primaryLinks: NavLink[] = visible([
  { href: "/bortaresor", label: "Bortaresor", show: featureFlags.ENABLE_AWAYGAMES },
  { href: "/nyheter", label: "Nyheter" },
  { href: "/bortaguiden", label: "Bortaguiden" },
  { href: "/kronikor", label: "Krönikor" }
]);

/** Inline from xl; behind "Mer" on smaller desktop screens. */
const moreLinks: NavLink[] = visible([
  { href: "/sasongforsasong", label: "Säsong för säsong" },
  { href: "https://forum.vastrasidan.se", label: "Forum", external: true },
  { href: "https://iksirius.github.io/index.html", label: "Sånger", external: true },
  { href: "/omoss", label: "Om oss" },
  { href: "/notiser", label: "Notiser", show: featureFlags.ENABLE_NOTIFICATIONS }
]);

/** In the phone menu, where the browser offers it (Chrome, Edge, Samsung Internet): installs the app. */
const InstallAppItem = () => {
  const { canInstall, install } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <li>
      <button
        type="button"
        onClick={() => void install()}
        className="block w-full rounded py-4 pl-3 pr-4 text-left text-white lg:p-0"
      >
        Installera appen
      </button>
    </li>
  );
};

interface NavItemProps {
  link: NavLink;
  className?: string;
  onClick?: () => void;
}

const NavItem = ({ link, className, onClick }: NavItemProps) => (
  <Link
    prefetch={false}
    href={link.href}
    className={className}
    onClick={onClick}
    {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
  >
    {link.label}
  </Link>
);

const MoreMenu = () => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="hover:text-gray-200"
      >
        Mer ▾
      </button>
      {open && (
        <ul className="absolute left-0 top-8 z-50 w-48 rounded-lg bg-gray-700 py-1 shadow">
          {moreLinks.map((link) => (
            <li key={link.href}>
              <NavItem
                link={link}
                onClick={() => setOpen(false)}
                className="block px-4 py-2 text-sm text-gray-200 hover:bg-gray-600 hover:text-white"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Signed-out visitors are pointed to sign in only once accounts are launched. */
const advertisesAccounts = featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_ACCOUNT_LINKS;

/** Signed in, and allowed to see the account menu: everyone with login on, else admins only. */
const showsAccountMenu = (user: AppSession["user"] | null): user is AppSession["user"] =>
  !!user && (featureFlags.ENABLE_LOGIN || user.role === Role.ADMIN);

const useSignOut = () => {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    await router.push("/");
  };
};

const userMenuItemClass =
  "block w-full px-4 py-2 text-left text-sm text-gray-200 hover:bg-gray-600 hover:text-white";

interface UserMenuProps {
  className?: string;
  /** Called when an item is picked, so the menu can close. */
  onNavigate: () => void;
}

const UserMenu = ({ className, onNavigate }: UserMenuProps) => {
  const { user } = useAppSession();
  const signOut = useSignOut();
  const accountLinks: NavLink[] = visible([
    {
      href: "/mina-medlemskap",
      label: "Mina medlemskap",
      show: featureFlags.ENABLE_MEMBERSHIPS && featureFlags.ENABLE_LOGIN
    },
    { href: "/mina-bussresor", label: "Mina bussresor", show: featureFlags.ENABLE_LOGIN },
    { href: "/aret-som-gatt", label: "Året som gått", show: featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_REWIND },
    { href: "/admin", label: "Admin", show: user?.role === Role.ADMIN },
    { href: "/konto", label: "Konto", show: featureFlags.ENABLE_LOGIN }
  ]);
  return (
    <div
      className={`z-50 my-4 w-56 list-none divide-y divide-gray-600 rounded-lg bg-gray-700 text-base shadow ${className || ""}`}
      id="user-dropdown"
    >
      <div className="px-4 py-3">
        {user && (
          <>
            <span className="block text-sm text-white">
              {user.name}
            </span>
            <span className="block truncate text-sm text-gray-400">
              {user.email}
            </span>
            {featureFlags.ENABLE_MEMBERSHIPS && (
              <span className="block truncate text-sm text-gray-400">
                {user.isMember ? "Medlem" : "Inte medlem"}
              </span>
            )}
          </>
        )}
      </div>
      <ul className="rounded-b-lg" aria-labelledby="user-menu-button">
        {accountLinks.map((link) => (
          <li key={link.href}>
            <NavItem link={link} onClick={onNavigate} className={userMenuItemClass} />
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={async () => {
              onNavigate();
              await signOut();
            }}
            className={`${userMenuItemClass} rounded-b-lg`}
          >
            Logga ut
          </button>
        </li>
      </ul>
    </div>
  );
};

export const Navigation = () => {
  const [open, setOpen] = useState(false);
  const [openUserMenu, setOpenUserMenu] = useState(false);
  const { user } = useAppSession();
  const router = useRouter();
  const userMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(userMenuRef, () => setOpenUserMenu(false));
  // The hamburger panel sits inside the nav bar, so any press below the bar closes it
  const navRef = useRef<HTMLElement>(null);
  useClickOutside(navRef, () => setOpen(false));
  // "?" until the profile has a name, so the menu (and "Logga ut") is always reachable
  const initials = `${user?.firstName[0] ?? ""}${user?.lastName[0] ?? ""}` || "?";
  return (
    <nav ref={navRef} className="fixed z-50 w-full border-gray-200 bg-gray-900">
      <div className="mx-auto flex max-w-screen-xl flex-wrap items-center justify-between p-4">
        <Link prefetch={false} href="/" className="flex items-center">
          <div className="relative mr-3 h-8 w-8">
            <Image
              src="/favicon/android-icon-192x192.png"
              alt="Västra Sidan Logo"
              fill
            />
          </div>
          <span className="self-center whitespace-nowrap text-xl font-semibold text-white">
            Västra Sidan
          </span>
        </Link>
        <div className="ml-10 hidden flex-1 flex-row items-center space-x-4 whitespace-nowrap lg:flex">
          {primaryLinks.map((link) => (
            <NavItem key={link.href} link={link} className="hover:text-gray-200" />
          ))}
          {moreLinks.map((link) => (
            <NavItem key={link.href} link={link} className="hidden hover:text-gray-200 xl:inline" />
          ))}
          <div className="xl:hidden">
            <MoreMenu />
          </div>
        </div>
        <div className="flex items-center lg:order-2">
          {!user?.isMember && featureFlags.ENABLE_MEMBERSHIPS && (
            <Button asChild>
              <Link prefetch={false}
                href="/bli-medlem"
                className="!mb-0 mr-3 hidden lg:flex lg:items-center"
              >
                <p>Bli medlem</p>
              </Link>
            </Button>
          )}
          {!user && advertisesAccounts && (
            <Button
              className="!mb-0 mr-3"
              onClick={async (e) => {
                e.preventDefault();
                await router.push("/loggain");
              }}
            >
              <p>Logga in</p>
            </Button>
          )}
          {showsAccountMenu(user) && (
            <div ref={userMenuRef} className="relative mr-3">
              <button
                type="button"
                id="user-menu-button"
                aria-label="Kontomeny"
                aria-expanded={openUserMenu}
                onClick={() => {
                  setOpenUserMenu(!openUserMenu);
                  setOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-900 p-5 font-bold hover:bg-blue-800"
              >
                {initials}
              </button>
              {openUserMenu && (
                <UserMenu
                  className="absolute right-0 top-8"
                  onNavigate={() => setOpenUserMenu(false)}
                />
              )}
            </div>
          )}
          <button
            onClick={() => {
              setOpen(!open);
              setOpenUserMenu(false);
            }}
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg p-2 text-sm text-gray-400 hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-600 lg:hidden"
            aria-controls="navbar-user"
            aria-expanded={open}
          >
            <span className="sr-only">Öppna huvudmenyn</span>
            <svg
              className="h-5 w-5"
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 17 14"
            >
              <path stroke="currentColor" d="M1 1h15M1 7h15M1 13h15" />
            </svg>
          </button>
        </div>
        <div
          className={`w-full items-center justify-between lg:order-1 lg:hidden lg:w-auto ${open ? "" : "hidden"}`}
          id="navbar-user"
        >
          <ul
            onClick={() => setOpen(false)}
            className="mt-4 flex flex-col divide-y rounded-lg border border-gray-700 bg-gray-800 font-medium"
          >
            {!user?.isMember && featureFlags.ENABLE_MEMBERSHIPS && (
              <li>
                <Link prefetch={false}
                  href="/bli-medlem"
                  className="block rounded py-4 pl-3 pr-4 text-white lg:p-0"
                >
                  Bli medlem
                </Link>
              </li>
            )}
            <li>
              <Link prefetch={false}
                href="/medlem/glomt-lank"
                className="block rounded py-4 pl-3 pr-4 text-white lg:p-0"
              >
                Hämta medlemskap
              </Link>
            </li>
            {[...primaryLinks, ...moreLinks].map((link) => (
              <li key={link.href}>
                <NavItem link={link} className="block rounded py-4 pl-3 pr-4 text-white lg:p-0" />
              </li>
            ))}
            {featureFlags.ENABLE_NOTIFICATIONS && <InstallAppItem />}
          </ul>
        </div>
      </div>
      <AccountBanner />
    </nav>
  );
};
