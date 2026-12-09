import { Role } from "~/generated/prisma/browser";
import { useAppSession } from "~/utils/authClient";
import { ButtonLink } from "~/components/atoms/ButtonLink/ButtonLink";
import Card from "~/components/atoms/CardLink/CardLink";
import { api } from "~/utils/api";
import { isUpcoming } from "~/utils/adminTrips";
import { featureFlags } from "~/utils/featureFlags";

export default function Admin() {
  const { user } = useAppSession();

  const { data: events } = api.admin.getEvents.useQuery(
    undefined,
    { enabled: !!user && user.role === Role.ADMIN, staleTime: 0 }
    );

  const { data: members } = api.admin.getActiveMembers.useQuery(
    undefined,
    { enabled: !!user && user.role === Role.ADMIN, staleTime: 0 }
  );
  if (!events || !members) {
    return <p className="text-center">Laddar...</p>
  }
  const upcomingEvents = events.filter((event) => event.active && isUpcoming(event.date))

  return (
    <div className="flex flex-col md:flex-row justify-center align-middle gap-4">
      {featureFlags.ENABLE_MEMBERSHIPS && (
        <Card 
          title="Antal medlemmar"
          className="w-full md:w-96 space-y-0 md:h-52"
          contentClassName="flex flex-col justify-between"
        >
          <p className="text-4xl">{members.length}</p>
          <ButtonLink href="/admin/members" className="w-full">Hantera medlemmar</ButtonLink>
        </Card>
      )}
      <Card 
        title="Kommande bussresor"
        className="w-full md:w-96 space-y-0 md:h-52"
        contentClassName="flex flex-col justify-between"
      >
        <p className="text-4xl">{upcomingEvents.length}</p>
        <ButtonLink href="/admin/events" className="w-full">Se alla bussresor</ButtonLink>
      </Card>
      <Card
        title="Notiser"
        className="w-full md:w-96 space-y-0 md:h-52"
        contentClassName="flex flex-col justify-between"
      >
        <p>Skicka en pushnotis till medlemmar eller resenärer.</p>
        <ButtonLink href="/admin/notiser" className="w-full">Skicka notis</ButtonLink>
      </Card>
      {featureFlags.ENABLE_REWIND && (
        <Card
          title="Året som gått"
          className="w-full md:w-96 space-y-0 md:h-52"
          contentClassName="flex flex-col justify-between"
        >
          <p>Koppla resor till matcher så att de räknas i medlemmarnas återblick.</p>
          <ButtonLink href="/admin/rewind" className="w-full">Hantera resor</ButtonLink>
        </Card>
      )}
    </div>
  )
}
