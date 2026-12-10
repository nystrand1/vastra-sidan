import {
  MembershipType,
  Sport,
  StripePaymentStatus,
  StripeRefundStatus
} from "~/generated/prisma/browser";
import { z } from "zod";
import { env } from "~/env.mjs";
import { MAX_FAMILY_MEMBERS } from "~/utils/constants";
import { BROADCAST_TOPICS, PUSH_TOPICS, isAllowedPushEndpoint } from "~/utils/push";

export const participantSchema = z.object({
  firstName: z.string({ required_error: "Ange förnamn" }).min(1, { message: "Ange förnamn" }),
  lastName: z.string({ required_error: "Ange efternamn" }).min(1, { message: "Ange efternamn" }),
  email: z.string({ required_error: "Ange email" }).trim().toLowerCase().email({ message: "Felaktig email" }),
  phone: z.string({ required_error: "Ange telefonnummer" }).min(1, { message: "Ange telefonnummer" }),
  consent: z
    .boolean()
    .default(false)
    .refine((x) => x, { message: "Du måste godkänna villkoren" }),
  note: z.string().optional(),
  busId: z.string({ required_error: "Välj buss" }).min(1, { message: "Välj buss" }),
  member: z.boolean(),
  youth: z.boolean()
});

export const transferBookingFormSchema = z.object({
  firstName: z.string({ required_error: "Ange förnamn" }).trim().min(1, { message: "Ange förnamn" }),
  lastName: z.string({ required_error: "Ange efternamn" }).trim().min(1, { message: "Ange efternamn" }),
  email: z.string({ required_error: "Ange email" }).trim().toLowerCase().email({ message: "Felaktig email" }),
  phone: z.string({ required_error: "Ange telefonnummer" }).trim().min(1, { message: "Ange telefonnummer" }),
  consent: z.boolean().refine((x) => x, { message: "Du måste bekräfta att du förstår villkoren" })
});

export const transferBookingSchema = transferBookingFormSchema.extend({
  token: z.string()
});

export const eventSignupSchema = z.object({
  participants: participantSchema.array()
});

export const adminAddParticipantSchema = z.object({
  eventId: z.string(),
  firstName: z.string({ required_error: "Ange förnamn" }).min(1, { message: "Ange förnamn" }),
  lastName: z.string({ required_error: "Ange efternamn" }).min(1, { message: "Ange efternamn" }),
  email: z.string({ required_error: "Ange email" }).trim().toLowerCase().email({ message: "Felaktig email" }),
  phone: z.string({ required_error: "Ange telefonnummer" }).min(1, { message: "Ange telefonnummer" }),
  note: z.string().optional(),
  busId: z.string({ required_error: "Välj buss" }).min(1, { message: "Välj buss" }),
  member: z.boolean(),
  youth: z.boolean()
});

const StripePaymentStatuses: [StripePaymentStatus, ...StripePaymentStatus[]] = [
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  Object.values(StripePaymentStatus)[0]!,
  ...Object.values(StripePaymentStatus).slice(1)
];

const StripeRefundStatuses: [StripeRefundStatus, ...StripeRefundStatus[]] = [
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  Object.values(StripeRefundStatus)[0]!,
  ...Object.values(StripeRefundStatus).slice(1)
];

export const StripeCallbackPaymentSchema = z.object({
  id: z.string(),
  payeePaymentReference: z.string(),
  paymentReference: z.string(),
  callbackUrl: z.string(),
  payerAlias: z.string(),
  payeeAlias: z.string(),
  currency: z.string(),
  message: z.string(),
  errorMessage: z.string().nullable(),
  status: z.enum(StripePaymentStatuses),
  amount: z.number(),
  dateCreated: z.string(),
  datePaid: z.string().nullable(),
  errorCode: z.string().nullable()
});

export const StripeCallbackRefundSchema = z.object({
  amount: z.preprocess((val) => Number(val), z.number()),
  originalPaymentReference: z.string(),
  dateCreated: z.string(),
  datePaid: z.string().optional(),
  payerPaymentReference: z.string().nullable(),
  payerAlias: z.string(),
  callbackUrl: z.string(),
  currency: z.string(),
  id: z.string(),
  payeeAlias: z.string().nullable(),
  message: z.string(),
  status: z.enum(StripeRefundStatuses)
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email({ message: "Felaktig email" }),
  password: z
    .string()
    .min(8, { message: "Lösenordet måste vara minst 8 tecken" })
    .max(64, { message: "Lösenordet får inte vara mer än 64 tecken" })
});

export const memberSignupSchema = z
  .object({
    firstName: z
      .string({ required_error: "Ange förnamn" })
      .min(1, { message: "Ange förnamn" }),
    lastName: z
      .string({ required_error: "Ange efternamn" })
      .min(1, { message: "Ange efternamn" }),
    email: z
      .string({ required_error: "Ange email" })
      .trim()
      .toLowerCase()
      .email({ message: "Felaktig email" }),
    acceptedTerms: z.literal<boolean>(true, {
      message: "Du måste acceptera villkoren",
      required_error: "Du måste acceptera villkoren",      
    }),
    membershipType: z.nativeEnum(MembershipType),
    membershipId: z.string({ required_error: "Välj medlemskap" }).min(1),
    phone: z
      .string({ required_error: "Ange telefonnummer" })
      .min(1, { message: "Ange telefonnummer" }),
    additionalMembers: z
      .array(
        z.object({
          firstName: z
            .string({ required_error: "Ange förnamn" })
            .min(1, { message: "Ange förnamn" }),
          lastName: z
            .string({ required_error: "Ange efternamn" })
            .min(1, { message: "Ange efternamn" }),
          phone: z.string().optional(),
          email: z
            .string({ required_error: "Ange email" })
            .trim()
      .toLowerCase()
      .email({ message: "Felaktig email" })
        })
      )
      .max(MAX_FAMILY_MEMBERS, { message: `Max ${MAX_FAMILY_MEMBERS} familjemedlemmar` })
      .optional()
  })
  .refine(
    (x) => {
      // Require additional members if membership type is family
      if (x.membershipType === MembershipType.FAMILY) {
        return x.additionalMembers && x.additionalMembers.length > 0;
      }
      return true;
    },
    { message: "Familjemedlemskap kräver minst en familjemedlem" }
  ).refine((x) => {
    // All emails must be unique
    if (x.membershipType === MembershipType.FAMILY) {
      const emails = [x.email, ...(x.additionalMembers ?? []).map((m) => m.email)];
      return new Set(emails).size === emails.length;
    }
    return true;
  }, { message: 'Alla emailadresser måste vara unika' });

export const passkeyNameSchema = z
  .string()
  .trim()
  .min(1, "Namnet får inte vara tomt")
  .max(50, "Namnet får vara högst 50 tecken");

export const profileSchema = z.object({
  firstName: z
    .string()
    .min(1, { message: "Förnamn måste vara minst 1 tecken" }),
  lastName: z
    .string()
    .min(1, { message: "Efternamn måste vara minst 1 tecken" }),
  phone: z.string().min(1, { message: "Felaktigt nummer" })
});

export const updatePasswordSchema = z
  .object({
    oldPassword: z.string().min(8).max(64),
    newPassword: z.string().min(8).max(64),
    confirmPassword: z.string().min(8).max(64)
  })
  .refine((x) => x.newPassword === x.confirmPassword, {
    message: "Lösenorden matchar inte"
  });

export const updateMemberSchema = z.object({
  id: z.string(),
  firstName: z.string().trim().min(1, { message: "Ange förnamn" }),
  lastName: z.string().trim().min(1, { message: "Ange efternamn" }),
  email: z.string().trim().toLowerCase().email({ message: "Felaktig email" }),
  phone: z.string().trim()
});

export const updateParticipantSchema = z.object({
  id: z.string(),
  email: z.string().trim().toLowerCase().email().optional(),
  phone: z.string().optional()
});

export const adminAddMemberSchema = z
  .object({
    firstName: z.string({ required_error: "Ange förnamn" }).min(1, { message: "Ange förnamn" }),
    lastName: z.string({ required_error: "Ange efternamn" }).min(1, { message: "Ange efternamn" }),
    email: z.string({ required_error: "Ange email" }).trim().toLowerCase().email({ message: "Felaktig email" }),
    phone: z.string({ required_error: "Ange telefonnummer" }).min(1, { message: "Ange telefonnummer" }),
    membershipType: z.nativeEnum(MembershipType),
    membershipId: z.string({ required_error: "Välj medlemskap" }).min(1, { message: "Välj medlemskap" }),
    additionalMembers: z
      .array(
        z.object({
          firstName: z.string({ required_error: "Ange förnamn" }).min(1, { message: "Ange förnamn" }),
          lastName: z.string({ required_error: "Ange efternamn" }).min(1, { message: "Ange efternamn" }),
          phone: z.string().optional(),
          email: z.string({ required_error: "Ange email" }).trim().toLowerCase().email({ message: "Felaktig email" })
        })
      )
      .max(MAX_FAMILY_MEMBERS, { message: `Max ${MAX_FAMILY_MEMBERS} familjemedlemmar` })
      .optional()
  })
  .refine(
    (x) => {
      if (x.membershipType === MembershipType.FAMILY) {
        return x.additionalMembers && x.additionalMembers.length > 0;
      }
      return true;
    },
    { message: "Familjemedlemskap kräver minst en familjemedlem", path: ["additionalMembers"] }
  ).refine((x) => {
    // All emails must be unique
    if (x.membershipType === MembershipType.FAMILY) {
      const emails = [x.email, ...(x.additionalMembers ?? []).map((m) => m.email)];
      return new Set(emails).size === emails.length;
    }
    return true;
  }, { message: 'Alla emailadresser måste vara unika', path: ['additionalMembers'] });

export const addFamilyMemberSchema = z.object({
  ownerId: z.string(),
  member: z.object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.string().trim().toLowerCase().email(),
    phone: z.string().optional()
  })
});

/** One rewind: a sport and its period ("2026" for football, "2025-26" for bandy). */
export const rewindIdSchema = z.object({
  sport: z.nativeEnum(Sport),
  period: z.string().regex(/^\d{4}(-\d{2})?$/)
});

const pushEndpointField = z
  .string()
  .url()
  .max(2048)
  .refine(isAllowedPushEndpoint, { message: "Okänd pushtjänst" });

/** Unpadded base64url that decodes to exactly `bytes` bytes (the column holds up to 191 characters). */
const base64urlBytes = (bytes: number) =>
  z
    .string()
    .max(191)
    .regex(/^[A-Za-z0-9_-]+$/)
    // Unpadded base64url: n characters decode to floor(n * 3 / 4) bytes (no Buffer: this runs in the browser too)
    .refine((value) => value.length % 4 !== 1 && Math.floor((value.length * 3) / 4) === bytes);

export const pushDeviceSchema = z.object({
  endpoint: pushEndpointField,
  keys: z.object({
    p256dh: base64urlBytes(65),
    auth: base64urlBytes(16)
  }),
  userAgent: z.string().max(500).optional()
});

export const pushEndpointSchema = z.object({ endpoint: pushEndpointField });

export const pushTopicsUpdateSchema = z.object({
  endpoint: pushEndpointField,
  topics: z.object(
    Object.fromEntries(PUSH_TOPICS.map((topic) => [topic, z.boolean()])) as Record<
      (typeof PUSH_TOPICS)[number],
      z.ZodBoolean
    >
  ).partial()
});

/** A path on this site: browsers drop tabs/newlines and treat `\` as `/`, so resolve it to be sure. */
const isSameSitePath = (path: string): boolean => {
  if (!path.startsWith("/") || /[\x00-\x20\x7f\\]/.test(path)) return false;
  try {
    return new URL(path, "https://link.invalid").origin === "https://link.invalid";
  } catch {
    return false;
  }
};

/** vastrasidan.se, and this deployment's own address (staging, localhost) */
const siteHosts = (): Set<string> => {
  const hosts = new Set(["vastrasidan.se", "www.vastrasidan.se"]);
  try {
    hosts.add(new URL(env.NEXT_PUBLIC_WEBSITE_URL).host);
  } catch {
    // no own address: vastrasidan.se only
  }
  return hosts;
};

/**
 * A link an admin typed or pasted, as a path on this site: a path stays as it is, and a full link
 * to the site (with or without `https://`) becomes its path. Null for anything else.
 */
export const toSitePath = (link: string): string | null => {
  if (link.startsWith("/")) return isSameSitePath(link) ? link : null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password ||
    !siteHosts().has(url.host)
  ) {
    return null;
  }
  const path = `${url.pathname}${url.search}${url.hash}`;
  return isSameSitePath(path) ? path : null;
};

export const pushAudienceInputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("topic"), topic: z.enum(BROADCAST_TOPICS) }),
  z.object({
    type: z.literal("trip"),
    eventId: z.string().min(1),
    busId: z.string().min(1).optional()
  })
]);

export const pushComposeSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { message: "Skriv en rubrik" })
    .max(50, { message: "Rubriken får vara högst 50 tecken" }),
  body: z
    .string()
    .trim()
    .min(1, { message: "Skriv en text" })
    .max(150, { message: "Texten får vara högst 150 tecken" }),
  path: z
    .string()
    .trim()
    .transform((link, ctx) => {
      const path = toSitePath(link);
      if (path === null) {
        ctx.addIssue({ code: "custom", message: "Länken måste gå till vastrasidan.se" });
        return z.NEVER;
      }
      return path;
    })
    .pipe(z.string().max(300, { message: "Länken är för lång" }))
    .optional(),
  audience: pushAudienceInputSchema
});

export const memberListViewSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("active") }),
  z.object({ kind: z.literal("season"), wordpressId: z.string().min(1) }),
  z.object({ kind: z.literal("notRenewed"), wordpressId: z.string().min(1) })
]);
export type MemberListView = z.infer<typeof memberListViewSchema>;
