import { Container, Head, Hr, Html, Img, Section, Tailwind, Text } from "react-email";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

export interface TripCancelledProps {
  eventName: string;
  eventDate: Date;
  /** The cancelled bus, or null when the whole trip is cancelled */
  busName: string | null;
  reason: string | null;
  /** The seats this person travels on */
  heldSeats: string[];
  /** What this person gets back, when the money goes to them */
  refund: { /** In kronor */ amount: number; seats: string[] } | null;
  /** Who gets the money for a seat this person holds but didn't pay for */
  moneyGoesTo: "buyer" | "payer" | null;
  websiteUrl: string;
}

const previewProps: TripCancelledProps = {
  eventName: "Västerås SK - 05 januari",
  eventDate: new Date(),
  busName: "Buss 2",
  reason: "För få anmälda",
  heldSeats: ["Bo Berg"],
  refund: { amount: 800, seats: ["Bo Berg", "Cia Cederlund"] },
  moneyGoesTo: null,
  websiteUrl: "http://localhost:3000"
};

/** The subject, and the push's title: the bus's name, or "Resan" for the whole trip. */
export const tripCancelledSubject = (eventName: string, busName: string | null) =>
  busName ? `${busName} till ${eventName} är inställd` : `Resan till ${eventName} är inställd`;

/** Sent once to everyone with a seat on a bus (or trip) an admin cancelled, and to whoever paid. */
export const TripCancelled = ({
  eventName = previewProps.eventName,
  eventDate = previewProps.eventDate,
  busName = previewProps.busName,
  reason = previewProps.reason,
  heldSeats = previewProps.heldSeats,
  refund = previewProps.refund,
  moneyGoesTo = previewProps.moneyGoesTo,
  websiteUrl = previewProps.websiteUrl
}: TripCancelledProps) => {
  const formattedDate = formatSwedishTime(eventDate, "yyyy-MM-dd");
  const names = [...new Set([...heldSeats, ...(refund?.seats ?? [])])];
  const subject = tripCancelledSubject(eventName, busName);
  return (
    <Tailwind>
      <Html className="bg-slate-900 font-sans">
        <Head>
          <title>{subject}</title>
        </Head>
        <Section className="bg-slate-900 p-4">
          <Img src={`${websiteUrl}/static/vss_buss.jpg`} width="40%" className="m-auto" />
        </Section>
        <Section className="bg-slate-800 p-4 text-white">
          <Container>
            <Text className="text-center text-5xl">
              {busName ? "Bussen är inställd" : "Resan är inställd"}
            </Text>
            <Hr />
            <Text className="text-lg">{`${subject} (${formattedDate}).`}</Text>
            {reason && <Text className="text-lg">{`Anledning: ${reason}`}</Text>}
            {names.length > 0 && (
              <Text className="text-lg">{`Det gäller: ${names.join(", ")}`}</Text>
            )}
            {refund && (
              <Text className="text-lg">
                {`Vi betalar tillbaka ${refund.amount} kr till kortet eller Swish-kontot som användes. Det brukar ta 5–10 bankdagar.`}
              </Text>
            )}
            {moneyGoesTo === "buyer" && (
              <Text className="text-lg">
                Pengarna betalas tillbaka till den som köpte platsen från början.
              </Text>
            )}
            {moneyGoesTo === "payer" && (
              <Text className="text-lg">
                Pengarna betalas tillbaka till den som betalade bokningen.
              </Text>
            )}
            <Hr />
            <Text className="text-lg">Frågor? Mejla info@vastrasidan.se</Text>
          </Container>
        </Section>
      </Html>
    </Tailwind>
  );
};

export default TripCancelled;
