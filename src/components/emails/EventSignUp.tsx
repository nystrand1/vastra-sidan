import {
  Button,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Link,
  Section,
  Tailwind,
  Text
} from "react-email";
import { type ParticipantWithBusAndEvent } from "~/server/api/routers/eventPayment";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { getTransportLabels, isTrainEvent } from "~/utils/transport";

interface EventSignUpProps {
  participant: ParticipantWithBusAndEvent;
  cancellationUrl: string;
  transferred?: boolean;
  showAccountLink: boolean;
  accountUrl?: string;
}

const mockBus: EventSignUpProps["participant"]["bus"] = {
  id: "testbus",
  name: "Testbuss",
  eventId: "testevent",
  seats: 50,
  createdAt: new Date(),
  updatedAt: new Date(),
  cancelledAt: null,
  cancelReason: null
};

const mockEvent: EventSignUpProps["participant"]["event"] = {
  id: "testevent",
  name: "Testevent",
  description: "Testevent",
  date: new Date(),
  defaultPrice: 100,
  memberPrice: 100,
  youthPrice: 100,
  youthMemberPrice: 100,
  createdAt: new Date(),
  updatedAt: new Date(),
  active: true,
  refundable: true,
  siriusMatchId: null,
  sport: null,
  matchLinkedManually: false,
  cancelledAt: null,
  cancelReason: null
};

const mockParticipant: EventSignUpProps["participant"] = {
  id: "testpersson",
  name: "Test Testsson",
  email: "test@testsson.com",
  userEmail: "test@testsson.com",
  payAmount: 100,
  phone: "0701234567",
  createdAt: new Date(),
  updatedAt: new Date(),
  eventId: "testevent",
  youth: false,
  member: false,
  bus: mockBus,
  cancellationDate: new Date(),
  cancellationToken: "testtoken",
  note: "Testnote",
  busId: "testbus",
  event: mockEvent,
  checkedIn: false,
  cancelNoticeSentAt: null
};

// VERCEL_URL on Vercel previews, WEBSITE_URL on EC2
const baseUrl = process.env.VERCEL_URL
  ? `https://${process.env.VERCEL_URL}`
  : (process.env.WEBSITE_URL ?? "http://localhost:3000");

export const EventSignUp = ({
  participant = mockParticipant,
  cancellationUrl,
  transferred = false,
  showAccountLink,
  accountUrl
}: EventSignUpProps) => {
  const { name, payAmount, note, bus, event } = participant;

  const formattedDate = formatSwedishTime(event.date, "yyyy-MM-dd");
  const departureTime = formatSwedishTime(event.date, "HH:mm");

  const { name: eventName } = event;
  const transport = getTransportLabels(isTrainEvent(event));
  return (
    <Tailwind>
      <Html className="bg-slate-900 font-sans">
        <Head>
          <title>{transferred ? `Plats överlåten: ${eventName}` : `Anmälan till ${eventName}`}</title>
        </Head>
        <Section className="bg-slate-900 p-4">
          <Img
            src={`${baseUrl}/static/vss_buss.jpg`}
            width="40%"
            className="m-auto"
          />
        </Section>
        <Section className="bg-slate-800 p-4 text-white">
          <Container>
            <Text className="text-center text-5xl">
              {transferred ? "Platsen har överlåtits till dig" : "Tack för anmälan"}
            </Text>
            <Hr />
            <Container>
              <Text className="text-lg">Event: {eventName}</Text>
              <Text className="text-lg">Namn: {name}</Text>
              {bus && <Text className="text-lg">{transport.label}: {bus.name}</Text>}
              <Text className="text-lg">Datum: {formattedDate}</Text>
              <Text className="text-lg">Avgångstid: {departureTime}</Text>
              <Text className="text-lg">Pris: {payAmount} kr</Text>
              {note && <Text className="text-lg">Övrigt: {note}</Text>}
            </Container>
            <Hr />
            {transferred && (
              <Text className="text-lg">
                Platsen kan inte avbokas via hemsidan. Kontakta info@vastrasidan.se om du
                behöver avboka.
              </Text>
            )}
            {transferred && (participant.member || participant.youth) && (
              <Text className="text-lg">
                Platsen är köpt till medlems-/ungdomspris. Du måste uppfylla villkoren för det,
                och bussvärdarna kan kontrollera det.
              </Text>
            )}
            <Text className="text-lg">
              Du kan hantera din bokning genom att klicka på knappen nedan
            </Text>
            <Button
              href={cancellationUrl}
              className="rounded bg-blue-500 px-4 py-2 font-bold text-white hover:bg-blue-700"
            >
              Hantera bokning
            </Button>
            {showAccountLink && accountUrl && (
              <Text className="text-lg">
                <Link href={accountUrl} className="text-blue-300">
                  Logga in på vastrasidan.se för att se alla dina resor
                </Link>
              </Text>
            )}
          </Container>
        </Section>
      </Html>
    </Tailwind>
  );
};

export default EventSignUp;
