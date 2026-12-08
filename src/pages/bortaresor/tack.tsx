import { useRouter } from "next/router";
import Card from "~/components/atoms/CardLink/CardLink";
import { NonRefundableNotice } from "~/components/atoms/NonRefundableNotice/NonRefundableNotice";
import { Wysiwyg } from "~/components/atoms/Wysiwyg/Wysiwyg";
import Link from "next/link";
import { Button } from "~/components/ui/button";
import { usePushNotifications } from "~/hooks/usePushNotifications";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";


/** Offered under the confirmation to signed-in visitors who haven't turned notifications on. */
const NotificationsPrompt = ({ refundable }: { refundable: boolean }) => {
  const { support, permission, subscribed, busy, enable } = usePushNotifications();
  if (
    (support !== "supported" && support !== "ios-needs-install") ||
    permission === "denied" ||
    subscribed
  ) {
    return null;
  }
  return (
    <Card
      title={refundable ? "Vill du få en påminnelse innan avresan?" : "Vill du få notiser om din resa?"} titleClassName="text-center !text-xl" className="order-3">
      <div className="flex justify-center">
        {support === "ios-needs-install" ? (
          <Button asChild>
            <Link href="/notiser">Slå på notiser</Link>
          </Button>
        ) : (
          <Button onClick={() => void enable()} disabled={busy}>
            Slå på notiser
          </Button>
        )}
      </div>
    </Card>
  );
};

const ThanksPage = () => {
  const { user } = useAppSession();
  const { payment_intent: paymentId } = useRouter().query as { payment_intent: string };
  const { data, isLoading } = api.eventPayment.getBooking.useQuery({ paymentId: paymentId || '' }, { enabled: !!paymentId, staleTime: 0 })

  if (!paymentId) {
    return null;
  }
  
  if (isLoading) return (
    <div className="grid md:grid-cols-1 gap-4 md:items-stretch flex-wrap justify-center w-full md:6/12 lg:w-5/12 m-auto">
      <Card
        title="Laddar..."
        titleClassName="text-center !text-2xl"
        className="order-2 md:order-1"
      />
    </div>
  );

  if (!data) {
    return (
      <div className="grid md:grid-cols-1 gap-4 md:items-stretch flex-wrap justify-center w-full md:6/12 lg:w-5/12 m-auto">
        <Card
          title="Något gick fel"
          titleClassName="text-center !text-2xl"
          className="order-2 md:order-1"
        >
          <p>Det gick inte att hitta din bokning. Var god kontakta oss på <a href="mailto:info@vastrasidan.se">info@vastrasidan.se</a>
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="grid md:grid-cols-1 gap-4 md:items-stretch flex-wrap justify-center w-full md:6/12 lg:w-5/12 m-auto">
      <Card
        title={`Bokningsbekräftelse: ${data.eventName}`}
        titleClassName="text-center !text-2xl"
        className="order-2 md:order-1"
      >
        <div className="divide-y-2">
          {data.participants.length === 0 && (
            // Every seat on the booking has been transferred to someone else
            <p className="py-2">Platserna i den här bokningen har överlåtits.</p>
          )}
          {data.participants.map((participant, i) => (
            <div key={i} className="flex justify-between flex-col py-2">
              <p>Namn: {participant.name}</p>
              <p>Email: {participant.email}</p>
              <p>Pris: {participant.payAmount} kr</p>
              {participant.note && (
                <p>Övrigt: {participant.note}</p>
              )}
            </div>
          ))}
          <div className="py-2">
            <p>Avgångstid: {data.departureTime}</p>
            <p>Totalpris: {data.totalPrice} kr</p>
            {data.gameInfo && (
              <Wysiwyg content={`Reseinfo: ${data.gameInfo}`} />
            )}
            {data.refundable ? (
              <p>
                Avbokning kan endast ske senast 36 timmar innan avresa annars debiteras du fullt pris.
              </p>
            ) : (
              <NonRefundableNotice />
            )}
          </div>
        </div>
      </Card>
      {featureFlags.ENABLE_NOTIFICATIONS && user && <NotificationsPrompt refundable={data.refundable} />}
    </div>
  )
};


export default ThanksPage;