import { type inferRouterOutputs } from "@trpc/server";
import { differenceInCalendarDays } from "date-fns";
import { sv } from "date-fns/locale/sv";
import Error from "next/error";
import { type ReactNode, useState } from "react";
import { PiCaretDown } from "react-icons/pi";
import { ParticipantInfo } from "~/components/common/ParticipantInfo/ParticipantInfo";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { type AppRouter } from "~/server/api/root";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { getTransportLabels } from "~/utils/transport";
import LoginPage from "./loggain";

type MyTrip = inferRouterOutputs<AppRouter>["user"]["getMyBookings"]["upcoming"][number];
type MySeat = MyTrip["seats"][number];

const seatStatus = (seat: MySeat) => {
  // An admin cancelled the bus or the trip; it says so even once the refund is through
  if (seat.busCancelled) return "Inställd";
  if (seat.hasCancelled) return "Avbokad";
  if (seat.refundPending) return "Återbetalning behandlas";
  if (seat.transferredAway) return "Överlåten";
  return null;
};

/** The seat is still the user's to travel on: not cancelled, refunded or given away. */
const isActive = (seat: MySeat) => seatStatus(seat) === null;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A date part in Swedish, e.g. "lördag 13 december". */
const swedishDate = (date: Date, format: string) => formatSwedishTime(date, format, { locale: sv });

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const busName = (trip: MyTrip, seat: MySeat) => trip.buses.find((bus) => bus.id === seat.busId)?.name;

/** "Buss 1 · 250 kr", leaving out what the seat doesn't have. */
const seatDetail = (trip: MyTrip, seat: MySeat) =>
  [busName(trip, seat), seat.payAmount !== null ? `${seat.payAmount} kr` : null]
    .filter(Boolean)
    .join(" · ");

/** Calendar days until departure, in Swedish time. */
const countdown = (date: Date) => {
  const days = differenceInCalendarDays(
    new Date(formatSwedishTime(date, "yyyy-MM-dd")),
    new Date(formatSwedishTime(new Date(), "yyyy-MM-dd"))
  );
  if (days <= 0) return "Idag";
  if (days === 1) return "Imorgon";
  return `Om ${days} dagar`;
};

/** One label for a past trip: the seats' shared status, or a note that some of them changed. */
const tripStatus = (trip: MyTrip) => {
  const statuses = trip.seats.map(seatStatus);
  const changed = statuses.filter(Boolean);
  if (changed.length === 0) return null;
  if (changed.length === statuses.length && new Set(changed).size === 1) return changed[0];
  if (trip.seats.some((seat) => seat.busCancelled)) return "Delvis inställd";
  return trip.seats.some((seat) => seat.hasCancelled || seat.refundPending)
    ? "Delvis avbokad"
    : "Delvis överlåten";
};

const StatusChip = ({ children }: { children: ReactNode }) => (
  <span className="shrink-0 whitespace-nowrap rounded-full border border-white/25 px-2 py-0.5 text-xs text-slate-300">
    {children}
  </span>
);

const SectionHeading = ({ children }: { children: ReactNode }) => (
  <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">{children}</h2>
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

const UpcomingSeat = ({
  trip,
  seat,
  onChanged
}: {
  trip: MyTrip;
  seat: MySeat;
  onChanged: () => Promise<unknown>;
}) => {
  const [open, setOpen] = useState(false);
  const status = seatStatus(seat);
  const canManage =
    !!seat.cancellationToken && !seat.hasCancelled && !seat.refundPending && !seat.busCancelled;
  const transport = getTransportLabels(trip.isTrain);
  const busOptions = trip.buses.map((bus) => {
    const fullyBooked = bus.availableSeats <= 0;
    return {
      value: bus.id,
      label:
        `${bus.name} - (${bus._count.passengers}/${bus.seats})` +
        (bus.cancelled ? " - Inställd" : fullyBooked ? " - Fullbokad" : ""),
      disabled: fullyBooked
    };
  });
  const detail = seatDetail(trip, seat);

  return (
    <li className="border-t border-white/10">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <Initials name={seat.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{seat.name}</p>
          {detail && <p className="text-sm text-slate-400">{detail}</p>}
          {seat.busCancelled && (
            <p className="text-sm text-slate-300">
              {seat.cancelReason ? `${seat.cancelReason}. ` : ""}Du får tillbaka hela beloppet.
            </p>
          )}
        </div>
        {status && <StatusChip>{status}</StatusChip>}
        {canManage && (
          <Button
            variant="outline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="h-11 w-auto shrink-0 border-white/25 bg-transparent px-4 text-sm hover:bg-white/10 hover:text-white"
          >
            {open ? "Stäng" : "Hantera"}
          </Button>
        )}
      </div>
      {canManage && open && seat.cancellationToken && (
        <div className="px-4 pb-4">
          <ParticipantInfo
            {...seat}
            cancellationToken={seat.cancellationToken}
            busOptions={busOptions}
            transport={transport}
            onChanged={onChanged}
            showDetails={false}
          />
        </div>
      )}
    </li>
  );
};

const UpcomingTrip = ({ trip, onChanged }: { trip: MyTrip; onChanged: () => Promise<unknown> }) => (
  <article className="overflow-hidden rounded-lg border border-white/15 bg-slate-700/40">
    <div className="flex items-start justify-between gap-3 p-4">
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">{trip.eventName}</h3>
        <p className="text-sm text-slate-300">
          {capitalise(swedishDate(trip.date, "EEEE d MMMM"))} · Avgång {trip.departureTime}
        </p>
      </div>
      <span className="shrink-0 rounded-full bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground">
        {countdown(trip.date)}
      </span>
    </div>
    <ul>
      {trip.seats.map((seat, i) => (
        <UpcomingSeat
          key={seat.cancellationToken ?? `${seat.email}-${i}`}
          trip={trip}
          seat={seat}
          onChanged={onChanged}
        />
      ))}
    </ul>
  </article>
);

const PastTrip = ({ trip }: { trip: MyTrip }) => {
  const [open, setOpen] = useState(false);
  const status = tripStatus(trip);
  const buses = [...new Set(trip.seats.map((seat) => busName(trip, seat)).filter(Boolean))];
  const sub = [plural(trip.seats.length, "plats", "platser"), ...buses].join(" · ");

  return (
    <li className="border-t border-white/10">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-left hover:bg-white/5"
      >
        <span className="flex w-10 shrink-0 flex-col items-center leading-tight">
          <span className="text-lg font-bold">{formatSwedishTime(trip.date, "d")}</span>
          <span className="text-xs font-semibold uppercase text-slate-400">
            {swedishDate(trip.date, "MMM").replace(".", "")}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">{trip.eventName}</span>
          <span className="text-sm text-slate-400">{sub}</span>
        </span>
        {status && <StatusChip>{status}</StatusChip>}
      </button>
      {open && (
        <ul className="space-y-1 pb-3 pl-[4.25rem] pr-4 text-sm text-slate-300">
          {trip.seats.map((seat, i) => (
            <li key={`${seat.email}-${i}`}>
              {[seat.name, seatDetail(trip, seat), seatStatus(seat)].filter(Boolean).join(" · ")}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

const PastYear = ({ year, trips, defaultOpen }: { year: string; trips: MyTrip[]; defaultOpen: boolean }) => {
  const [open, setOpen] = useState(defaultOpen);
  const seats = trips.flatMap((trip) => trip.seats).filter(isActive).length;

  return (
    <div className="overflow-hidden rounded-lg border border-white/15">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center gap-3 bg-slate-700/40 px-4 text-left"
      >
        <span className="w-14 text-xl font-bold">{year}</span>
        <span className="flex-1 text-sm text-slate-300">
          {plural(trips.length, "resa", "resor")} · {plural(seats, "plats", "platser")}
        </span>
        <PiCaretDown aria-hidden className={cn("h-5 w-5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul>
          {trips.map((trip) => (
            <PastTrip key={trip.eventId} trip={trip} />
          ))}
        </ul>
      )}
    </div>
  );
};

/** Past trips by year, latest first. The trips come latest first already. */
const byYear = (trips: MyTrip[]) => {
  const years: { year: string; trips: MyTrip[] }[] = [];
  for (const trip of trips) {
    const year = formatSwedishTime(trip.date, "yyyy");
    const last = years[years.length - 1];
    if (last?.year === year) {
      last.trips.push(trip);
    } else {
      years.push({ year, trips: [trip] });
    }
  }
  return years;
};

export const AwayGamesProfilePage = () => {
  const { user, isPending } = useAppSession();
  const { data, refetch } = api.user.getMyBookings.useQuery(undefined, {
    enabled: featureFlags.ENABLE_LOGIN && !!user
  });

  if (!featureFlags.ENABLE_LOGIN) {
    return <Error statusCode={404} />;
  }

  if (isPending) {
    return <p className="text-center">Laddar...</p>;
  }

  if (!user) {
    return <LoginPage />;
  }

  if (!data) {
    return <p className="text-center">Laddar...</p>;
  }

  return <MyTrips upcoming={data.upcoming} past={data.past} onChanged={refetch} />;
};

export const MyTrips = ({
  upcoming,
  past,
  onChanged
}: {
  upcoming: MyTrip[];
  past: MyTrip[];
  onChanged: () => Promise<unknown>;
}) => {
  const years = byYear(past);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
      <h1 className="text-3xl font-bold">Mina bussresor</h1>

      <section className="flex flex-col gap-3">
        <SectionHeading>Kommande resor</SectionHeading>
        {upcoming.length === 0 ? (
          <p>Du har inga kommande resor.</p>
        ) : (
          upcoming.map((trip) => <UpcomingTrip key={trip.eventId} trip={trip} onChanged={onChanged} />)
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>Tidigare resor</SectionHeading>
        {years.length === 0 ? (
          <p>Inga tidigare resor.</p>
        ) : (
          years.map(({ year, trips }, i) => (
            <PastYear key={year} year={year} trips={trips} defaultOpen={i === 0} />
          ))
        )}
      </section>
    </div>
  );
};

export default AwayGamesProfilePage;
