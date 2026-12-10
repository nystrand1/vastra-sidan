import { MembershipType } from "~/generated/prisma/browser";
import { Button, Container, Head, Hr, Html, Img, Link, Section, Tailwind, Text } from "react-email";

interface MemberSignupProps {
  member: {
    name: string,
    email: string,
    phone?: string,
  },
  membershipType: MembershipType,
  memberUrl: string,
  memberImageUrl: string,
  showAccountLink: boolean,
  accountUrl?: string,
  signupUrl?: string,
}

const mockMembership: MemberSignupProps = {
  member: {
    name: "Filip Nystrand",
    email: "filip.nystrand@gmail.com",
    phone: "0303000000",
  },
  membershipType: MembershipType.REGULAR,
  memberUrl: "https://example.com",
  showAccountLink: true,
  accountUrl: "https://example.com/loggain",
  signupUrl: "https://example.com/skapakonto",
  memberImageUrl: "https://cmsdev.vastrasidan.se/wp-content/uploads/2021/03/Medlemskort-2021.png"
}

export const MemberSignup = ({
  member = mockMembership.member,
  memberImageUrl = mockMembership.memberImageUrl,
  memberUrl = mockMembership.memberUrl,
  showAccountLink,
  accountUrl,
  signupUrl,
}: MemberSignupProps) => {
  return (
    <Tailwind>
      <Html className="bg-slate-900 font-sans">
        <Head>
          <title>Tack för att du blivit medlem!</title>
        </Head>
        <Section className="bg-slate-900 p-4">
          <Img src={memberImageUrl} className="m-auto" style={{ maxHeight: 400 }} />
        </Section>
        <Section className="bg-slate-800 p-4 text-white">
          <Container>
            <Text className="text-5xl text-center">Tack att du blivit medlem i Västra Sidan</Text>
            <Hr />
            <Container>
              <Text>
                Nu kan du njuta av alla medlemsförmåner som Västra Sidan har att erbjuda! Som t.ex rabatterade priser på Kaliber och Puben i samband med matcher, samt billigare bussresor till bortamatcher.
              </Text>
              <Text>
                Om du har några frågor eller funderingar är du välkommen att kontakta oss på info@vastrasidan.se
              </Text>
              <Text>
                Du kan med fördel bokmärka länken nedan för att snabbt komma åt ditt medlemskap.
              </Text>
              {showAccountLink && signupUrl && (
                <Text>
                  Du kan också{" "}
                  <Link href={signupUrl} className="text-blue-300">
                    skapa ett konto
                  </Link>{" "}
                  på vastrasidan.se med samma e-mail som du använde när du blev medlem. Då hittar du alltid ditt medlemskap där och kan enkelt hantera dina bussresor.
                </Text>
              )}
            </Container>
            <Section>
              <Text className='text-2xl'>
                Dina uppgifter
              </Text>
              <Text>
                {member.name}
              </Text>
              {member.email && (
                <Text>
                  {member.email}
                </Text>
              )}
              {member.phone && (
                <Text>
                  {member.phone}
                </Text>
              )}
            </Section>
            <Hr />
            <Button
              href={memberUrl}
              className="bg-blue-500 hover:bg-blue-700 font-bold py-2 px-4 rounded text-white"
            >
              Visa medlemskap
            </Button>
            {showAccountLink && accountUrl && (
              <Text>
                <Link href={accountUrl} className="text-blue-300">
                  Logga in på vastrasidan.se för att se alla dina medlemskap
                </Link>
              </Text>
            )}
          </Container>
        </Section>
      </Html>
    </Tailwind>
  );
}

export default MemberSignup;