import { sv } from "date-fns/locale";
import { type GetServerSidePropsContext } from "next";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { CancelDialog } from "~/components/admin/Bussresor/CancelDialog";
import { PassengerList } from "~/components/admin/Bussresor/PassengerList";
import { TripBuses } from "~/components/admin/Bussresor/TripBuses";
import { TripRefunds } from "~/components/admin/Bussresor/TripRefunds";
import { TripTravellerCounts } from "~/components/admin/Bussresor/TripTravellerCounts";
import { AddPassengerModal } from "~/components/admin/PassengerTable/AddPassengerModal";
import { DownloadPassengerListCsv } from "~/components/admin/PassengerTable/DownloadPassengerListCsv";
import { Role } from "~/generated/prisma/browser";
import { isUpcoming, relativeDay, sportLabel } from "~/utils/adminTrips";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { prisma } from "~/server/db";

export const AdminEventPage = () => {
  const { query } = useRouter();
  const { user } = useAppSession();
  const [selectedBus, setSelectedBus] = useState<string | null>(null);
  const utils = api.useUtils();
  const isAdmin = !!user && user.role === Role.ADMIN && !!query.id;
  const { data: event, isLoading } = api.admin.getEvent.useQuery(
    { id: query.id as string },
    {
      enabled: isAdmin,
      staleTime: 0
    }
  );
  const someCancelled = !!event && (event.cancelled || event.buses.some((bus) => bus.cancelled));
  const { data: cancellation } = api.admin.getCancellation.useQuery(
    { eventId: query.id as string },
    {
      enabled: isAdmin && someCancelled,
      staleTime: 0,
      // Refunds run in the background after cancelling
      refetchInterval: (q) => (q.state.data?.refunds.running ? 3000 : false)
    }
  );

  // Refunded travellers leave the passenger list: reload it once the refunds are done
  const refunding = cancellation?.refunds.running ?? false;
  const wasRefunding = useRef(refunding);
  useEffect(() => {
    if (wasRefunding.current && !refunding) void utils.admin.getEvent.invalidate();
    wasRefunding.current = refunding;
  }, [refunding, utils]);

  if (!event || isLoading) {
    return <p className="text-center">Laddar event...</p>;
  }

  const refresh = () =>
    Promise.all([utils.admin.getEvent.invalidate(), utils.admin.getCancellation.invalidate()]);
  const departed = new Date(event.date) <= new Date();
  const selected = event.buses.find((bus) => bus.name === selectedBus);

  const sport = sportLabel(event.sport);
  const meta = [
    sport,
    formatSwedishTime(event.date, "EEEE d MMMM yyyy", { locale: sv }),
    `avgång ${formatSwedishTime(event.date, "HH:mm")}`,
    isUpcoming(event.date) ? relativeDay(event.date) : null
  ]
    .filter(Boolean)
    .join(" · ");

  const actions = (
    <>
      <DownloadPassengerListCsv
        eventId={event.id}
        title={event.title}
        passengers={event.participants}
        className="w-full md:w-fit"
      />
      <AddPassengerModal
        eventId={event.id}
        buses={event.buses}
        triggerClassName="w-full md:w-fit"
      />
      {!departed && !event.cancelled && (
        <CancelDialog
          eventId={event.id}
          title="Ställ in resa"
          onDone={refresh}
          triggerClassName="w-full md:w-fit"
        />
      )}
    </>
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-10">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-2">
          <nav aria-label="Brödsmulor" className="text-sm text-slate-400">
            <Link href="/admin" className="hover:underline">
              Admin
            </Link>{" "}
            /{" "}
            <Link href="/admin/events" className="hover:underline">
              Bortaresor
            </Link>{" "}
            / <span aria-current="page">{event.title}</span>
          </nav>
          <h2 className="text-3xl">{event.title}</h2>
          <p className="text-sm text-slate-400">
            {meta}
            {event.cancelled ? (
              <span className="text-red-400">
                {" "}
                · Inställd{event.cancelReason && ` (${event.cancelReason})`}
              </span>
            ) : (
              !event.active && <span className="text-amber-300"> · Inte publicerad</span>
            )}
          </p>
        </div>
        <div className="hidden gap-2 md:flex">{actions}</div>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
        <TripBuses
          buses={event.buses}
          selectedBus={selectedBus}
          onSelectBus={setSelectedBus}
          selectedBusAction={
            selected &&
            !selected.cancelled &&
            !departed && (
              <CancelDialog
                key={selected.id}
                eventId={event.id}
                busId={selected.id}
                title={`Ställ in ${selected.name}`}
                onDone={refresh}
                triggerClassName="w-full md:w-fit"
              />
            )
          }
        >
          {actions}
        </TripBuses>
        <div className="flex flex-col gap-4">
          <TripTravellerCounts passengers={event.participants} />
          {someCancelled && cancellation && (
            <TripRefunds eventId={event.id} refunds={cancellation.refunds} onRetried={refresh} />
          )}
        </div>
      </div>

      <PassengerList
        eventId={event.id}
        passengers={event.participants}
        buses={event.buses}
        selectedBus={selectedBus}
        onSelectBus={setSelectedBus}
      />
    </div>
  );
};

export default AdminEventPage;

export async function getServerSideProps({ query }: GetServerSidePropsContext) {
  const { id } = query;
  if (!id) {
    return {
      notFound: true
    };
  }

  const event = await prisma.vastraEvent.findFirst({
    where: {
      id: id as string
    }
  });

  if (!event) {
    return {
      notFound: true
    };
  }

  return {
    props: {}
  };
}
