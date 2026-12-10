import { IdCardIcon, MailIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/router";
import toast from "react-hot-toast";
import { FamilyCard } from "~/components/admin/Medlemmar/FamilyCard";
import { MemberContactCard } from "~/components/admin/Medlemmar/MemberContactCard";
import { MembershipHistoryCard } from "~/components/admin/Medlemmar/MembershipHistoryCard";
import { Button } from "~/components/ui/button";
import { Role } from "~/generated/prisma/browser";
import { formatSwedishDate, TYPE_CHIP, typeLabel } from "~/utils/adminMembers";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

export default function AdminMemberPage() {
  const { user } = useAppSession();
  const { query } = useRouter();
  const id = query.id as string;
  const {
    data: member,
    isPending,
    error,
    refetch
  } = api.admin.getMemberById.useQuery(
    { id },
    {
      enabled: !!user && user.role === Role.ADMIN && !!id,
      staleTime: 0,
      retry: (count, error) => error.data?.code !== "NOT_FOUND" && count < 3
    }
  );
  const { mutateAsync: sendMemberLink, isPending: isSending } = api.admin.sendMemberLink.useMutation();

  if (!id || isPending) {
    return <p className="text-center">Laddar...</p>;
  }

  if (!member) {
    return (
      <p className="text-center">
        {error?.data?.code === "NOT_FOUND" ? "Medlemmen finns inte." : "Något gick fel, försök igen senare."}
      </p>
    );
  }

  const handleSendMemberLink = async () => {
    try {
      await toast.promise(sendMemberLink({ id: member.id }), {
        loading: "Skickar medlemslänk...",
        success: "Medlemslänk skickad!",
        error: "Något gick fel, försök igen senare."
      });
    } catch {
      // The error toast is already shown by toast.promise.
    }
  };

  const active = member.activeMembership;
  let meta = "Inget aktivt medlemskap";
  if (active) {
    if (active.becameMemberAt) {
      meta = `${active.name} – ${typeLabel(active.type)} · blev medlem ${formatSwedishDate(active.becameMemberAt)} kl. ${formatSwedishTime(active.becameMemberAt, "HH:mm")}`;
    } else if (active.type === "HONORARY") {
      meta = `${active.name} · Hedersmedlem`;
    } else {
      meta = `${active.name} – ${typeLabel(active.type)}`;
    }
  }

  const sendLinkButton = (className?: string) => (
    <Button type="button" size="lg" className={className} onClick={handleSendMemberLink} disabled={isSending}>
      <MailIcon />
      Skicka medlemslänk
    </Button>
  );
  const cardButton = (className?: string) => (
    <Button asChild variant="outline" size="lg" className={className}>
      <Link href={`/medlem/${member.token}`}>
        <IdCardIcon />
        Visa medlemskort
      </Link>
    </Button>
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-10">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-2">
          <nav aria-label="Brödsmulor" className="text-sm text-slate-400">
            <Link href="/admin" className="hover:underline">
              Admin
            </Link>{" "}
            /{" "}
            <Link href="/admin/members" className="hover:underline">
              Medlemmar
            </Link>{" "}
            / {member.name}
          </nav>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-3xl">{member.name}</h2>
            {active && <span className={TYPE_CHIP[active.type]}>{typeLabel(active.type)}</span>}
            {member.isFamilyOwner && (
              <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-xs text-slate-300">Ägare</span>
            )}
          </div>
          <p className="text-sm text-slate-400">{meta}</p>
        </div>
        {active && (
          <div className="hidden gap-2 md:flex">
            {sendLinkButton("w-fit")}
            {cardButton("w-fit")}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        <MemberContactCard member={member} onSaved={() => void refetch()}>
          {active && (
            <>
              {sendLinkButton("w-full")}
              {cardButton("w-full")}
            </>
          )}
        </MemberContactCard>
        {member.familyMembers !== null && <FamilyCard member={member} onChanged={() => void refetch()} />}
      </div>

      <MembershipHistoryCard history={member.history} />
    </div>
  );
}
