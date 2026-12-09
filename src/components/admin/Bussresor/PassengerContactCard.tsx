import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { type ReactNode, useEffect } from "react";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import { Form, FormField } from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { api, type RouterOutputs } from "~/utils/api";
import { updateParticipantSchema } from "~/utils/zodSchemas";

export type AdminPassenger = RouterOutputs["admin"]["getEventParticipantById"];

type ContactValues = z.infer<typeof updateParticipantSchema>;

export const PassengerContactCard = ({
  passenger,
  onSaved,
  children
}: {
  passenger: NonNullable<AdminPassenger>;
  onSaved: () => Promise<unknown>;
  children?: ReactNode;
}) => {
  const { mutateAsync: updateParticipant, isPending } = api.admin.updateEventParticipant.useMutation();

  const form = useForm<ContactValues>({
    resolver: zodResolver(updateParticipantSchema),
    defaultValues: { id: passenger.id, email: passenger.email, phone: passenger.phone }
  });

  const { reset } = form;
  useEffect(() => {
    reset({ id: passenger.id, email: passenger.email, phone: passenger.phone });
  }, [reset, passenger.id, passenger.email, passenger.phone]);

  const handleSave = async (data: ContactValues) => {
    try {
      await toast.promise(
        updateParticipant({ id: passenger.id, email: data.email, phone: data.phone }),
        {
          loading: "Uppdaterar deltagare...",
          success: "Deltagare uppdaterad!",
          error: "Något gick fel, försök igen senare."
        }
      );
      await onSaved();
      reset({ id: passenger.id, email: data.email, phone: data.phone });
    } catch (e) {
      captureException(e);
      console.error(e);
    }
  };

  return (
    <section
      aria-labelledby="passenger-contact-heading"
      className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4"
    >
      <h3 id="passenger-contact-heading" className="text-xl font-semibold">
        Kontaktuppgifter
      </h3>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSave)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="passenger-email">E-post</Label>
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <Input {...field} id="passenger-email" type="email" autoComplete="off" className="h-11" />
              )}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="passenger-phone">Telefon</Label>
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <Input {...field} id="passenger-phone" type="tel" autoComplete="off" className="h-11" />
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
      {passenger.note && (
        <div className="flex flex-col gap-1 border-t border-slate-600 pt-4">
          <h4 className="text-sm font-medium text-slate-400">Övrigt (från bokningen)</h4>
          <p className="whitespace-pre-wrap break-words">{passenger.note}</p>
        </div>
      )}
    </section>
  );
};
