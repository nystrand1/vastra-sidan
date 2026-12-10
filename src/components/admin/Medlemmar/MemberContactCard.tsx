import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { TRPCClientError } from "@trpc/client";
import { type ReactNode, useEffect } from "react";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import { Form, FormField } from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import type { MemberDetails } from "~/server/utils/admin/getMemberDetails";
import { api } from "~/utils/api";
import { updateMemberSchema } from "~/utils/zodSchemas";

type ContactValues = z.infer<typeof updateMemberSchema>;

const valuesOf = (member: MemberDetails): ContactValues => ({
  id: member.id,
  firstName: member.firstName,
  lastName: member.lastName,
  email: member.email,
  phone: member.phone
});

export const MemberContactCard = ({
  member,
  onSaved,
  children
}: {
  member: MemberDetails;
  onSaved: () => void;
  children?: ReactNode;
}) => {
  const utils = api.useUtils();
  const { mutateAsync: updateMember, isPending } = api.admin.updateMember.useMutation();

  const form = useForm<ContactValues>({
    resolver: zodResolver(updateMemberSchema),
    defaultValues: valuesOf(member)
  });

  const { reset } = form;
  useEffect(() => {
    reset({
      id: member.id,
      firstName: member.firstName,
      lastName: member.lastName,
      email: member.email,
      phone: member.phone
    });
  }, [reset, member.id, member.firstName, member.lastName, member.email, member.phone]);

  const handleSave = async (data: ContactValues) => {
    const toastId = toast.loading("Uppdaterar...");
    try {
      await updateMember({
        id: member.id,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        phone: data.phone
      });
      toast.success("Uppdaterad!", { id: toastId });
    } catch (error) {
      if (error instanceof TRPCClientError && (error.data as { code?: string } | undefined)?.code === "CONFLICT") {
        toast.error(error.message, { id: toastId });
      } else {
        captureException(error);
        toast.error("Något gick fel, försök igen senare.", { id: toastId });
      }
      return;
    }
    // The list is cached for a minute, so it would show the old name.
    await utils.admin.getMemberList.invalidate();
    onSaved();
  };

  return (
    <section
      aria-labelledby="member-contact-heading"
      className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
    >
      <h3 id="member-contact-heading" className="text-xl font-semibold">
        Kontaktuppgifter
      </h3>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSave)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-first-name">Förnamn</Label>
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <Input {...field} id="member-first-name" autoComplete="off" className="h-11" />
              )}
            />
            {form.formState.errors.firstName && (
              <p className="text-sm text-red-400">{form.formState.errors.firstName.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-last-name">Efternamn</Label>
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <Input {...field} id="member-last-name" autoComplete="off" className="h-11" />
              )}
            />
            {form.formState.errors.lastName && (
              <p className="text-sm text-red-400">{form.formState.errors.lastName.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-email">E-post</Label>
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <Input {...field} id="member-email" type="email" autoComplete="off" className="h-11" />
              )}
            />
            {form.formState.errors.email && (
              <p className="text-sm text-red-400">{form.formState.errors.email.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="member-phone">Telefon</Label>
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <Input {...field} id="member-phone" type="tel" autoComplete="off" className="h-11" />
              )}
            />
          </div>
          <Button
            type="submit"
            size="lg"
            className="md:w-fit"
            disabled={!form.formState.isDirty || isPending}
          >
            Spara ändringar
          </Button>
        </form>
      </Form>
      {children && <div className="flex flex-col gap-2 md:hidden">{children}</div>}
    </section>
  );
};
