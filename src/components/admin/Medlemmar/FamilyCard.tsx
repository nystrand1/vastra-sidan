import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { UserPlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import type { MemberDetails } from "~/server/utils/admin/getMemberDetails";
import { api } from "~/utils/api";
import { MAX_FAMILY_MEMBERS } from "~/utils/constants";
import { addFamilyMemberSchema } from "~/utils/zodSchemas";

type FamilyValues = z.infer<typeof addFamilyMemberSchema>;

const emptyValues = (ownerId: string): FamilyValues => ({
  ownerId,
  member: { firstName: "", lastName: "", email: "", phone: "" }
});

const AddFamilyMemberDialog = ({ ownerId, onAdded }: { ownerId: string; onAdded: () => void }) => {
  const [open, setOpen] = useState(false);
  const { mutateAsync: addFamilyMember } = api.admin.addFamilyMember.useMutation();

  const form = useForm<FamilyValues>({
    resolver: zodResolver(addFamilyMemberSchema),
    defaultValues: emptyValues(ownerId)
  });

  const handleSubmit = form.handleSubmit(async (data) => {
    try {
      await toast.promise(addFamilyMember({ ...data, ownerId }), {
        loading: "Lägger till familjemedlem...",
        success: "Familjemedlem tillagd!",
        error: "Något gick fel, skriv till Filip."
      });
    } catch (error) {
      captureException(error);
      return;
    }
    onAdded();
    form.reset(emptyValues(ownerId));
    setOpen(false);
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="lg">
          <UserPlusIcon />
          Lägg till familjemedlem
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-left">Lägg till familjemedlem</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="member.firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Förnamn</FormLabel>
                  <FormControl>
                    <Input className="h-11" placeholder="Förnamn..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="member.lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Efternamn</FormLabel>
                  <FormControl>
                    <Input className="h-11" placeholder="Efternamn..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="member.email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input className="h-11" placeholder="Email..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="member.phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Mobilnummer</FormLabel>
                  <FormControl>
                    <Input className="h-11" placeholder="Mobil..." {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" size="lg" disabled={!form.formState.isValid}>
              Lägg till
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export const FamilyCard = ({ member, onChanged }: { member: MemberDetails; onChanged: () => void }) => {
  const family = member.familyMembers ?? [];
  return (
    <section
      aria-labelledby="member-family-heading"
      className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 id="member-family-heading" className="text-xl font-semibold">
          Familj {member.familyName}
        </h3>
        <span className="shrink-0 text-sm text-slate-400">
          {family.length} av {MAX_FAMILY_MEMBERS} familjemedlemmar
        </span>
      </div>
      {family.length > 0 && (
        <ul className="flex flex-col gap-2">
          {family.map((familyMember) => (
            <li
              key={familyMember.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{familyMember.name}</span>
                  {familyMember.isOwner && (
                    <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-xs text-slate-300">
                      Ägare
                    </span>
                  )}
                </div>
                <span className="break-words text-sm text-slate-400">
                  {[familyMember.email, familyMember.phone].filter(Boolean).join(" · ")}
                </span>
              </div>
              <Button asChild variant="outline" size="lg" className="w-fit shrink-0">
                <Link href={`/admin/members/${familyMember.id}`}>Öppna</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {family.length < MAX_FAMILY_MEMBERS && <AddFamilyMemberDialog ownerId={member.ownerId} onAdded={onChanged} />}
    </section>
  );
};
