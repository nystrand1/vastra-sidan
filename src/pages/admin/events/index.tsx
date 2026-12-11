import Link from "next/link";
import { useMemo, useState } from "react";
import { HiddenUnpublishedNote } from "~/components/admin/Bussresor/HiddenUnpublishedNote";
import { PastTrips } from "~/components/admin/Bussresor/PastTrips";
import { UpcomingTripCard } from "~/components/admin/Bussresor/UpcomingTripCard";
import { Role } from "~/generated/prisma/browser";
import { isUpcoming } from "~/utils/adminTrips";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";

export default function AdminEvent() {
  const { user } = useAppSession();
  const [showUnpublished, setShowUnpublished] = useState(false);

  const utils = api.useUtils();
  const { data: events } = api.admin.getEvents.useQuery(undefined, {
    enabled: !!user && user.role === Role.ADMIN,
    staleTime: 0
  });

  const now = useMemo(() => new Date(), []);
  const { upcoming, past } = useMemo(() => {
    const all = events ?? [];
    return {
      upcoming: all
        .filter((trip) => isUpcoming(trip.date, now))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
      past: all.filter((trip) => !isUpcoming(trip.date, now))
    };
  }, [events, now]);

  if (!events) {
    return <p className="text-center">Laddar...</p>;
  }

  const unpublishedCount = upcoming.filter((trip) => !trip.active).length;
  const visible = showUnpublished ? upcoming : upcoming.filter((trip) => trip.active);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 pb-10">
      <div className="flex flex-col gap-2">
        <nav aria-label="Brödsmulor" className="text-sm text-slate-400">
          <Link href="/admin" className="hover:underline">
            Admin
          </Link>{" "}
          / <span aria-current="page">Bortaresor</span>
        </nav>
        <h2 className="text-3xl">Bortaresor</h2>
      </div>

      <section className="flex flex-col gap-4" aria-labelledby="upcoming-heading">
        <h3 id="upcoming-heading" className="text-xl font-semibold">
          Kommande{" "}
          <span className="text-sm font-normal text-slate-400">
            {visible.length === 1 ? "1 resa" : `${visible.length} resor`}
          </span>
        </h3>
        {visible.length === 0 ? (
          <p>Inga kommande resor.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,440px),1fr))] gap-4">
            {visible.map((trip) => (
              <UpcomingTripCard
                key={trip.id}
                trip={trip}
                now={now}
                onChanged={() => utils.admin.getEvents.invalidate()}
              />
            ))}
          </ul>
        )}
        <HiddenUnpublishedNote
          unpublishedCount={unpublishedCount}
          showing={showUnpublished}
          onToggle={() => setShowUnpublished((value) => !value)}
        />
      </section>

      <PastTrips trips={past} now={now} />
    </div>
  );
}
