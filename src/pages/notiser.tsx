import Error from "next/error";
import Head from "next/head";
import Link from "next/link";
import Card from "~/components/atoms/CardLink/CardLink";
import { IosInstallSteps } from "~/components/common/IosInstallSteps";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Label } from "~/components/ui/label";
import { Role } from "~/generated/prisma/browser";
import { usePushNotifications } from "~/hooks/usePushNotifications";
import { useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import { useInstallPrompt } from "~/utils/installPrompt";
import { PUSH_TOPICS, TOPIC_LABELS, type PushTopic } from "~/utils/push";

type Push = ReturnType<typeof usePushNotifications>;

/** Where the browser offers it (Chrome, Edge, Samsung Internet), a button that installs the app. */
const InstallApp = () => {
  const { canInstall, install } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <div className="space-y-2 border-t border-white/10 pt-4">
      <p className="font-medium">Västra Sidan som app</p>
      <p className="text-sm text-muted-foreground">Lägg till Västra Sidan bland dina appar och öppna den med ett tryck.</p>
      <Button className="w-auto" variant="outline" onClick={() => void install()}>
        Installera appen
      </Button>
    </div>
  );
};

const TopicToggles = ({ push, showTrips, signedIn }: { push: Push; showTrips: boolean; signedIn: boolean }) => (
  <ul className="space-y-3">
    {PUSH_TOPICS.filter((topic) => showTrips || topic !== "myTrips").map((topic: PushTopic) => {
      const { label, description } = TOPIC_LABELS[topic];
      const needsLogin = topic === "myTrips" && !signedIn;
      const id = `topic-${topic}`;
      return (
        <li key={topic} className="flex items-start gap-3">
          {!needsLogin && (
            <Checkbox
              id={id}
              className="mt-0.5"
              checked={push.topics?.[topic] ?? false}
              disabled={push.busy}
              onCheckedChange={(checked) => void push.setTopic(topic, checked === true)}
            />
          )}
          <div className="min-w-0">
            <Label htmlFor={id} className="font-medium">
              {label}
            </Label>
            {needsLogin ? (
              <p className="text-sm text-muted-foreground">
                <Link href="/loggain" className="underline">
                  Logga in
                </Link>{" "}
                för att få dessa
              </p>
            ) : (
              description && <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
        </li>
      );
    })}
  </ul>
);

const Settings = ({ push }: { push: Push }) => {
  const { user } = useAppSession();
  const showTrips = featureFlags.ENABLE_LOGIN || user?.role === Role.ADMIN;

  if (push.support === "loading") return <p>Laddar...</p>;
  if (push.support === "ios-needs-install") return <IosInstallSteps />;
  if (push.support === "unsupported") return <p>Din webbläsare stöder inte notiser</p>;
  if (push.permission === "denied") {
    return <p>Notiser är blockerade, ändra i webbläsarens inställningar</p>;
  }
  if (!push.subscribed) {
    return (
      <>
        <p>
          Få en notis när en ny bortaresa släpps, när det sätts in en extrabuss och när det händer något i
          föreningen.
        </p>
        <Button className="w-full" disabled={push.busy} onClick={() => void push.enable()}>
          Slå på notiser
        </Button>
      </>
    );
  }
  return (
    <>
      <p className="font-medium">Notiser är på för den här enheten</p>
      <TopicToggles push={push} showTrips={showTrips} signedIn={!!user} />
      <div className="flex flex-wrap gap-2">
        <Button className="w-auto" variant="outline" disabled={push.busy} onClick={() => void push.sendTest()}>
          Skicka en testnotis
        </Button>
        <Button className="w-auto" variant="outline" disabled={push.busy} onClick={() => void push.disable()}>
          Stäng av
        </Button>
      </div>
    </>
  );
};

export default function NotificationsPage() {
  const { user, isPending } = useAppSession();
  const push = usePushNotifications();
  // Admins see the page with the feature off, to try it before launch
  if (!featureFlags.ENABLE_NOTIFICATIONS) {
    if (isPending) return null;
    if (user?.role !== Role.ADMIN) return <Error statusCode={404} />;
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <Head>
        <title>Notiser</title>
      </Head>
      <Card title="Notiser" titleAsH1 className="w-full">
        <Settings push={push} />
        <InstallApp />
      </Card>
    </div>
  );
}
