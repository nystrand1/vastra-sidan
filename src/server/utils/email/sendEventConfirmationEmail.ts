import { env } from "~/env.mjs";
import { type ParticipantWithBusAndEvent } from "../../api/routers/eventPayment";
import EventSignUp from "~/components/emails/EventSignUp";
import { render } from "react-email";
import { featureFlags } from "~/utils/featureFlags";
import { sendSesEmail } from "./sendSesEmail";

export const sendEventConfirmationEmail = async (
  participant: ParticipantWithBusAndEvent,
  options: { transferred?: boolean } = {}
) => {
  const cancellationUrl = `${env.CANCELLATION_URL}?token=${
    participant?.cancellationToken || ""
  }`;

  return await sendSesEmail({
    to: participant.email,
    subject: options.transferred
      ? `Plats överlåten: ${participant?.event?.name}`
      : `Anmälan till ${participant?.event?.name}`,
    body: await render(
      EventSignUp({
        participant,
        cancellationUrl,
        transferred: options.transferred,
        showAccountLink: featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_ACCOUNT_LINKS,
        accountUrl: `${env.WEBSITE_URL}/loggain`
      })
    )
  });
};
