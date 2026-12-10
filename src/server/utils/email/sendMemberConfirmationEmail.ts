import { type Member, type Membership } from "~/generated/prisma/client";
import { render } from "react-email";
import MemberSignup from "~/components/emails/MemberSignUp";
import { env } from "~/env.mjs";
import { featureFlags } from "~/utils/featureFlags";
import { sendSesEmail } from "./sendSesEmail";

export const sendMemberConfirmationEmail = async (
  member: Member,
  membership: Membership
) => {
  const memberUrl = `${env.MEMBERSHIP_URL}/${member.memberToken}`;
  const formattedMember = {
    name: `${member.firstName} ${member.lastName}`,
    email: member.email,
    phone: member.phone
  };

  return await sendSesEmail({
    to: member.email,
    subject: `Tack för att du blivit medlem i Västra Sidan`,
    body: await render(
      MemberSignup({
        member: formattedMember,
        memberUrl,
        membershipType: membership.type,
        memberImageUrl: membership.imageUrl,
        showAccountLink: featureFlags.ENABLE_LOGIN && featureFlags.ENABLE_ACCOUNT_LINKS,
        accountUrl: `${env.WEBSITE_URL}/loggain`,
        signupUrl: `${env.WEBSITE_URL}/skapakonto`
      })
    )
  });
};
