import { sv } from "date-fns/locale";
import type { MembershipType } from "~/generated/prisma/browser";
import { friendlyMembershipNames } from "~/server/utils/membership";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { csvField } from "./csv";

export const TYPE_ORDER: MembershipType[] = ["REGULAR", "YOUTH", "FAMILY", "HONORARY"];

const TYPE_LABELS: Record<MembershipType, "Ordinarie" | "Ungdom" | "Familj" | "Heders"> = {
  REGULAR: "Ordinarie",
  YOUTH: "Ungdom",
  FAMILY: "Familj",
  HONORARY: "Heders"
};

export const typeLabel = (type: MembershipType) => TYPE_LABELS[type];

export const TYPE_CHIP: Record<MembershipType, string> = {
  REGULAR: "rounded-full bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300",
  YOUTH: "rounded-full bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300",
  FAMILY: "rounded-full bg-teal-500/20 px-2 py-0.5 text-xs text-teal-300",
  HONORARY: "rounded-full bg-yellow-500/20 px-2 py-0.5 text-xs text-yellow-300"
};

export type MatchablePayment = {
  id: string;
  stripePaymentId: string;
  createdAt: Date;
  membershipId: string | null;
  refunded: boolean;
};

const ADMIN_PREFIX = "admin-comp-";

export const matchPayments = <P extends MatchablePayment>(
  memberships: { id: string; type: MembershipType; startDate: Date; endDate: Date }[],
  payments: P[]
): Map<string, P | null> => {
  // Duplicate card rows become one candidate that keeps a link and a refund from any of them.
  const byStripeId = new Map<string, P>();
  const unique: P[] = [];
  for (const p of payments) {
    if (p.stripePaymentId.startsWith(ADMIN_PREFIX)) {
      unique.push(p);
      continue;
    }
    const first = byStripeId.get(p.stripePaymentId);
    if (!first) {
      const copy = { ...p };
      byStripeId.set(p.stripePaymentId, copy);
      unique.push(copy);
      continue;
    }
    first.membershipId ??= p.membershipId;
    first.refunded ||= p.refunded;
  }

  const result = new Map<string, P | null>();
  for (const m of memberships) {
    const linked = unique
      .filter((p) => p.membershipId === m.id)
      .sort((a, b) => Number(a.refunded) - Number(b.refunded) || b.createdAt.getTime() - a.createdAt.getTime());
    result.set(m.id, linked[0] ?? null);
  }

  const unused = unique
    .filter((p) => p.membershipId === null && !p.refunded)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const unlinked = memberships
    .filter((m) => m.type !== "HONORARY" && result.get(m.id) === null)
    .sort((a, b) => a.endDate.getTime() - b.endDate.getTime());
  for (const m of unlinked) {
    const index = unused.findIndex((p) => p.createdAt >= m.startDate && p.createdAt <= m.endDate);
    if (index === -1) continue;
    const [match] = unused.splice(index, 1);
    result.set(m.id, match ?? null);
  }
  return result;
};

export const formatSwedishDate = (date: Date) =>
  formatSwedishTime(date, "d MMM yyyy", { locale: sv }).replace(".", "");

export const formatKronor = (ore: number) =>
  `${new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 2 }).format(ore / 100)} kr`;

export const paymentText = (
  payment: { amount: number; stripePaymentId: string; refunded: boolean } | null,
  type: MembershipType
): string => {
  if (!payment) return type === "HONORARY" ? "Hedersmedlem" : "Ingen betalning hittad";
  const source = payment.stripePaymentId.startsWith(ADMIN_PREFIX) ? "Admin" : "Stripe";
  return [formatKronor(payment.amount), source, ...(payment.refunded ? ["Återbetald"] : [])].join(" · ");
};

export const memberMatchesSearch = (row: { name: string; email: string; phone: string }, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q)) return true;
  const digits = q.replace(/[\s-]/g, "");
  if (!/\d/.test(digits) || !/^[\d+]+$/.test(digits)) return false;
  return row.phone.replace(/[\s-]/g, "").includes(digits);
};

export type CsvMember = { name: string; email: string; phone: string; type: MembershipType };

const MEMBER_HEADER = "Namn,Email,Telefon,Typ av medlemskap";

export const buildMemberCsv = (rows: CsvMember[]): string =>
  [
    MEMBER_HEADER,
    ...rows.map((r) =>
      [r.name, r.email, `'${r.phone}`, friendlyMembershipNames[r.type]].map(csvField).join(",")
    )
  ].join("\n");
