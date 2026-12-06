import { type inferRouterOutputs } from "@trpc/server";
import { differenceInCalendarDays } from "date-fns";
import { sv } from "date-fns/locale/sv";
import Error from "next/error";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { PiCaretDown, PiIdentificationCard } from "react-icons/pi";
import { cn } from "~/lib/utils";
import { type AppRouter } from "~/server/api/root";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import LoginPage from "./loggain";

type MyMemberships = inferRouterOutputs<AppRouter>["user"]["getMyMemberships"];
type MembershipCard = MyMemberships["family"][number]["memberships"][number];

const isEnabled = featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_MEMBERSHIPS;

/** The membership's end date gets a countdown badge this many days ahead. */
const COUNTDOWN_DAYS = 30;

const swedishDate = (date: Date, format: string) => formatSwedishTime(date, format, { locale: sv });

/** Calendar days until the date, in Swedish time. */
const daysUntil = (date: Date) =>
  differenceInCalendarDays(
    new Date(formatSwedishTime(date, "yyyy-MM-dd")),
    new Date(formatSwedishTime(new Date(), "yyyy-MM-dd"))
  );

const expiryBadge = (expiresAt: Date) => {
  const days = daysUntil(expiresAt);
  if (days > COUNTDOWN_DAYS) return null;
  if (days <= 0) return "Går ut idag";
  if (days === 1) return "Går ut imorgon";
  return `Går ut om ${days} dagar`;
};

/** "Familjemedlemskap · t.o.m. 2025-12-31", the date kept on one line. */
const MembershipDetail = ({ membership }: { membership: MembershipCard }) => (
  <>
    {membership.type} ·{" "}
    <span className="whitespace-nowrap">t.o.m. {formatSwedishTime(membership.expiresAt, "yyyy-MM-dd")}</span>
  </>
);

const SectionHeading = ({ children }: { children: ReactNode }) => (
  <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">{children}</h2>
);

const StatusChip = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 whitespace-nowrap rounded-full border border-white/25 px-2 py-0.5 text-xs text-slate-300">
    {children}
  </span>
);

const Initials = ({ name }: { name: string }) => (
  <span
    aria-hidden
    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-600 text-sm font-semibold"
  >
    {name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("")}
  </span>
);

const ActiveMembership = ({ membership, memberToken }: { membership: MembershipCard; memberToken: string }) => {
  const badge = expiryBadge(membership.expiresAt);
  return (
    <article className="flex flex-col gap-4 rounded-lg border border-white/15 bg-slate-700/40 p-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-xl font-bold">{membership.name}</h3>
          {badge && (
            <span className="rounded-full bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground">
              {badge}
            </span>
          )}
        </div>
        <p className="text-sm text-slate-300">
          {membership.type} · Giltigt till {swedishDate(membership.expiresAt, "d MMMM yyyy")}
        </p>
      </div>
      <Link
        href={`/medlem/${memberToken}`}
        className="flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
      >
        <PiIdentificationCard aria-hidden className="h-5 w-5" />
        Visa medlemskort
      </Link>
    </article>
  );
};

const FamilyMember = ({ name, memberships }: MyMemberships["family"][number]) => {
  const [open, setOpen] = useState(false);
  const [latest, ...older] = memberships;
  if (!latest) return null;

  const summary = (
    <>
      <Initials name={name} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{name}</span>
        <span className="text-sm text-slate-400">
          {latest.name} · {latest.type}
        </span>
      </span>
      <StatusChip>{latest.expiresAt > new Date() ? "Aktivt" : "Utgånget"}</StatusChip>
    </>
  );

  return (
    <li className="border-t border-white/10 first:border-t-0">
      {older.length === 0 ? (
        <div className="flex min-h-16 items-center gap-3 px-4 py-2.5">{summary}</div>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/5"
          >
            {summary}
          </button>
          {open && (
            <ul className="space-y-2 pb-3 pl-16 pr-4 text-sm">
              {older.map((membership) => (
                <li key={membership.id} className="flex flex-col">
                  <span className="text-slate-200">{membership.name}</span>
                  <span className="text-slate-400">
                    <MembershipDetail membership={membership} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
};

const PastMemberships = ({ memberships }: { memberships: MembershipCard[] }) => {
  const [open, setOpen] = useState(true);
  const oldest = memberships[memberships.length - 1];

  return (
    <div className="overflow-hidden rounded-lg border border-white/15">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center gap-3 bg-slate-700/40 px-4 text-left"
      >
        <span className="flex-1 font-medium">
          {memberships.length} tidigare medlemskap
          {oldest && ` · sedan ${formatSwedishTime(oldest.expiresAt, "yyyy")}`}
        </span>
        <PiCaretDown aria-hidden className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul>
          {memberships.map((membership) => (
            <li
              key={membership.id}
              className="flex min-h-[60px] items-center gap-3 border-t border-white/10 px-4 py-2"
            >
              <span className="w-12 shrink-0 text-lg font-bold">
                {formatSwedishTime(membership.expiresAt, "yyyy")}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{membership.name}</span>
                <span className="text-sm text-slate-400">
                  <MembershipDetail membership={membership} />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const MyMembershipsList = ({ own, family }: { own: NonNullable<MyMemberships["own"]>; family: MyMemberships["family"] }) => (
  <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
    <h1 className="text-3xl font-bold">Mina medlemskap</h1>

    <section className="flex flex-col gap-3">
      <SectionHeading>{own.active.length > 1 ? "Aktiva medlemskap" : "Aktivt medlemskap"}</SectionHeading>
      {own.active.length === 0 ? (
        <p>Du har inga aktiva medlemskap.</p>
      ) : (
        own.active.map((membership) => (
          <ActiveMembership key={membership.id} membership={membership} memberToken={own.memberToken} />
        ))
      )}
    </section>

    {family.length > 0 && (
      <section className="flex flex-col gap-3">
        <SectionHeading>Familj</SectionHeading>
        <ul className="overflow-hidden rounded-lg border border-white/15">
          {family.map((member, i) => (
            <FamilyMember key={`${i}-${member.name}`} {...member} />
          ))}
        </ul>
      </section>
    )}

    {own.expired.length > 0 && (
      <section className="flex flex-col gap-3">
        <SectionHeading>Tidigare medlemskap</SectionHeading>
        <PastMemberships memberships={own.expired} />
      </section>
    )}
  </div>
);

export const MembershipsPage = () => {
  const { user, isPending } = useAppSession();
  const { data, isError } = api.user.getMyMemberships.useQuery(undefined, {
    enabled: isEnabled && !!user
  });

  if (!isEnabled) {
    return <Error statusCode={404} />;
  }

  if (isPending) {
    return <p className="text-center">Laddar...</p>;
  }

  if (!user) {
    return <LoginPage />;
  }

  if (isError) {
    return (
      <p className="text-center">
        Det gick inte att hämta dina medlemskap. Försök igen senare.
      </p>
    );
  }

  if (!data) {
    return <p className="text-center">Laddar...</p>;
  }

  const { own, family } = data;
  if (
    !own ||
    (own.active.length === 0 && own.expired.length === 0 && family.length === 0)
  ) {
    return (
      <div className="flex flex-col items-center gap-4">
        <p>Du har inga medlemskap.</p>
        <Link className="font-semibold underline" href="/bli-medlem">
          Bli medlem
        </Link>
      </div>
    );
  }

  return <MyMembershipsList own={own} family={family} />;
};

export default MembershipsPage;
