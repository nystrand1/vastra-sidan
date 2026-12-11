import { sv } from "date-fns/locale";
import Link from "next/link";
import { useRouter } from "next/router";
import { PassengerBusPicker } from "~/components/admin/Bussresor/PassengerBusPicker";
import { PassengerContactCard } from "~/components/admin/Bussresor/PassengerContactCard";
import { PassengerTransfers } from "~/components/admin/Bussresor/PassengerTransfers";
import { SendConfirmationButton } from "~/components/admin/Bussresor/SendConfirmationButton";
import { type AdminBus } from "~/utils/adminTrips";
import { api } from "~/utils/api";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

export const AdminParticipantPage = () => {
  const { query } = useRouter();

  const participantId = query.participant as string;

  const {
    data: participant,
    isLoading,
    refetch: refetchParticipant
  } = api.admin.getEventParticipantById.useQuery(
    { id: participantId },
    { enabled: !!participantId, staleTime: 0 }
  );

  if (isLoading) {
    return <p className="text-center">Laddar deltagare...</p>;
  }

  if (!participant) {
    return <p className="text-center">Deltagare hittades inte.</p>;
  }

  const buses: AdminBus[] = participant.event.buses.map((bus) => ({
    id: bus.id,
    name: bus.name,
    seats: bus.seats,
    passengers: bus._count.passengers,
    cancelled: bus.cancelled
  }));

  const meta = [
    participant.bus?.name,
    `anmäld ${formatSwedishTime(participant.createdAt, "d MMM yyyy", { locale: sv }).replace(".", "")} kl. ${formatSwedishTime(participant.createdAt, "HH:mm")}`
  ]
    .filter(Boolean)
    .join(" · ");

  const refetch = () => refetchParticipant();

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
            /{" "}
            <Link href={`/admin/events/${participant.event.id}`} className="hover:underline">
              {participant.event.name}
            </Link>
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-3xl">{participant.name}</h2>
            {participant.member && (
              <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">Medlem</span>
            )}
            {participant.youth && (
              <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">
                Ungdom
              </span>
            )}
            {!participant.member && !participant.youth && (
              <span className="text-sm text-slate-400">Vuxen</span>
            )}
          </div>
          <p className="text-sm text-slate-400">{meta}</p>
        </div>
        <SendConfirmationButton
          participantId={participant.id}
          disabled={!participant.email}
          className="hidden md:inline-flex md:w-fit"
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <PassengerContactCard passenger={participant} onSaved={refetch}>
          <SendConfirmationButton
            participantId={participant.id}
            disabled={!participant.email}
            className="w-full"
          />
        </PassengerContactCard>
        <PassengerBusPicker
          participantId={participant.id}
          currentBusId={participant.bus?.id ?? null}
          buses={buses}
          onChanged={refetch}
        />
      </div>

      <PassengerTransfers transfers={participant.transfers} />
    </div>
  );
};

export default AdminParticipantPage;
