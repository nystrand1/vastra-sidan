import { Role } from "~/generated/prisma/browser";
import { type GetServerSidePropsContext } from "next";
import { useAppSession } from "~/utils/authClient";
import { useRouter } from "next/router";
import { AddPassengerModal } from "~/components/admin/PassengerTable/AddPassengerModal";
import { columns } from "~/components/admin/PassengerTable/Columns";
import { DownloadPassengerListCsv } from "~/components/admin/PassengerTable/DownloadPassengerListCsv";
import { PassengerTable } from "~/components/admin/PassengerTable/PassengerTable";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import { prisma } from "~/server/db";
import { api } from "~/utils/api";

export const AdminEventPage = () => {
  const { query, push } = useRouter();
  const { user } = useAppSession();
  const { data: event, isLoading } = api.admin.getEvent.useQuery(
    { id: query.id as string },
    {
      enabled:
        !!user &&
        user.role === Role.ADMIN &&
        !!query.id,
      staleTime: 0
    }
  );

  if (!event || isLoading) {
    return <p className="text-center">Laddar event...</p>;
  }

  const amountYouthMembers = event.participants.filter(
    (participant) => participant.member && participant.youth
  ).length;
  const amountYouthNonMembers = event.participants.filter(
    (participant) => !participant.member && participant.youth
  ).length;
  const amountAdultMembers = event.participants.filter(
    (participant) => participant.member && !participant.youth
  ).length;
  const amountAdultNonMembers = event.participants.filter(
    (participant) => !participant.member && !participant.youth
  ).length;

  const allOption = [{ label: "Alla", value: "" }];
  const busOptions = event?.buses.map((bus) => ({
    label: `${bus.name} (${bus.passengers < bus.seats ? `${bus.passengers}/${bus.seats}` : "Full"})`,
    value: bus.name
  }));

  const allOptions = allOption.concat(busOptions ?? []);

  return (
    <div className="flex flex-col justify-center gap-4 align-middle">
      <Card>
        <CardHeader>
          <p className="text-3xl">{event.title}</p>
          <div className="flex flex-col gap-2 md:flex-row">
            <DownloadPassengerListCsv
              eventId={event.id}
              passengers={event.participants}
              title={event.title}
            />
            <AddPassengerModal eventId={event.id} buses={event.buses} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-2 flex flex-row gap-4">
            <div>
              <p className="text-lg font-medium">Vuxna:</p>
              <p>Medlemmar: {amountAdultMembers}</p>
              <p>Icke-medlemmar: {amountAdultNonMembers}</p>
            </div>
            <div>
              <p className="text-lg font-medium">Ungdomar:</p>
              <p>Medlemmar: {amountYouthMembers}</p>
              <p>Icke-medlemmar: {amountYouthNonMembers}</p>
            </div>
          </div>
          <PassengerTable
            busOptions={allOptions}
            data={event?.participants ?? []}
            columns={columns}
            onRowClick={(id) =>
              push(`/admin/events/${query.id as string}/${id}`)
            }
          />
        </CardContent>
      </Card>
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
