import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { TRPCClientError } from "@trpc/client";
import { StarIcon, UserPlusIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "react-hot-toast";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "~/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "~/components/ui/select";
import { cn } from "~/lib/utils";
import { api } from "~/utils/api";
import { adminAddMemberSchema } from "~/utils/zodSchemas";

const defaultValues = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  membershipId: ""
};

export const AddHonoraryMemberDialog = ({
  triggerClassName
}: {
  triggerClassName?: string;
}) => {
  const [open, setOpen] = useState(false);
  const utils = api.useUtils();
  const { data: memberships } = api.admin.getAvailableMemberships.useQuery(
    undefined,
    { staleTime: 0 }
  );
  const { mutateAsync: addMember } = api.admin.addMember.useMutation({
    // The member can be saved even when the confirmation email fails, so refresh either way
    onSettled: () =>
      Promise.all([
        utils.admin.getMemberList.invalidate(),
        utils.admin.getMemberSeasons.invalidate(),
        utils.admin.getActiveMembers.invalidate()
      ])
  });

  const form = useForm<z.infer<typeof adminAddMemberSchema>>({
    resolver: zodResolver(adminAddMemberSchema),
    defaultValues
  });

  // With exactly one membership there is no field to choose it in
  const onlyMembershipId =
    memberships?.length === 1 ? memberships[0]!.id : undefined;
  useEffect(() => {
    if (onlyMembershipId) form.setValue("membershipId", onlyMembershipId);
  }, [onlyMembershipId, form]);

  const reset = () =>
    form.reset({ ...defaultValues, membershipId: onlyMembershipId ?? "" });

  const handleSubmit = async (values: z.infer<typeof adminAddMemberSchema>) => {
    try {
      await addMember(values);
      toast.success("Medlem tillagd");
      reset();
      setOpen(false);
    } catch (error) {
      if (error instanceof TRPCClientError) {
        if (error.message === "Har redan detta medlemskap") {
          toast.error("Medlemmen har redan detta medlemskap.");
          return;
        }
        if (
          error.message === "Bara hedersmedlemskap kan läggas till här" ||
          error.message === "Medlemskapet går inte att lägga till just nu"
        ) {
          toast.error(error.message);
          return;
        }
      }
      captureException(error);
      toast.error("Något gick fel, försök igen!");
    }
  };

  const noMemberships = memberships?.length === 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button className={cn("h-11 w-fit", triggerClassName)}>
          <UserPlusIcon className="w-4 h-4" />
          Lägg till hedersmedlem
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Lägg till hedersmedlem</DialogTitle>
        </DialogHeader>
        {noMemberships ? (
          <p className="text-sm text-slate-400">
            Det finns inget hedersmedlemskap att lägga till just nu.
          </p>
        ) : (
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(handleSubmit)}
              className="space-y-3"
            >
              {memberships && memberships.length > 1 ? (
                <FormField
                  control={form.control}
                  name="membershipId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Medlemskap</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger className="h-11">
                            <SelectValue placeholder="Välj medlemskap..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {memberships.map((membership) => (
                            <SelectItem key={membership.id} value={membership.id}>
                              {membership.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : (
                memberships?.[0] && (
                  <div className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-yellow-500/20 text-yellow-300">
                      <StarIcon className="h-4 w-4" />
                    </span>
                    <div className="flex flex-col">
                      <span className="font-medium">{memberships[0].name}</span>
                      <span className="text-sm text-slate-400">
                        Utan betalning
                      </span>
                    </div>
                  </div>
                )
              )}
              <FormField
                control={form.control}
                name="firstName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Förnamn</FormLabel>
                    <FormControl>
                      <Input
                        className="h-11"
                        placeholder="Förnamn..."
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="lastName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Efternamn</FormLabel>
                    <FormControl>
                      <Input
                        className="h-11"
                        placeholder="Efternamn..."
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>E-post</FormLabel>
                    <FormControl>
                      <Input
                        className="h-11"
                        type="email"
                        placeholder="E-post..."
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      Finns e-postadressen redan i registret får den medlemmen
                      hedersmedlemskapet.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mobilnummer</FormLabel>
                    <FormControl>
                      <Input
                        className="h-11"
                        type="tel"
                        placeholder="Mobil..."
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button
                disabled={form.formState.isSubmitting || !memberships}
                type="submit"
                className="h-11 w-full"
              >
                Lägg till hedersmedlem
              </Button>
              <p className="text-center text-sm text-slate-400">
                Bekräftelsemail med medlemslänk skickas till medlemmen.
              </p>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
};
