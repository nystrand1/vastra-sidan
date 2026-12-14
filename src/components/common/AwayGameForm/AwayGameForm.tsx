import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { Elements } from "@stripe/react-stripe-js";
import { TRPCClientError } from "@trpc/client";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { toast } from "react-hot-toast";
import { twMerge } from "tailwind-merge";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "~/components/ui/form";
import { Input } from "~/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import getStripe from "~/utils/stripePromise";
import { eventSignupSchema } from "~/utils/zodSchemas";
import { api } from "../../../utils/api";
import { StripeWidget } from "../StripeWidget/StripeWidget";
import { getParticipantPrice } from "~/utils/event/getParticipantPrice";
import { Textarea } from "~/components/ui/textarea";
import { useAppSession } from "~/utils/authClient";
import { getTransportLabels, isTrainEvent } from "~/utils/transport";
import { MEMBERSHIP_LOOKUP_KEY, useMembershipLookups } from "~/hooks/useMembershipLookups";
import { useQueryClient } from "@tanstack/react-query";
import { firstPassengerWithEmail } from "~/utils/event/firstPassengerWithEmail";
import { MembershipLine } from "./MembershipLine";
import {
  forgetPendingTripBooking,
  readPendingTripBooking,
  rememberPendingTripBooking
} from "~/utils/event/pendingTripBooking";

const stripePromise = getStripe();


export const AwayGameForm = () => {
  const { query } = useRouter();
  const { id } = query as { id: string };
  const { data: awayGame, isLoading } = api.public.getAwayGame.useQuery({ id: id });
  const { mutateAsync: createPaymentIntent, data: payment } = api.eventPayment.requestTripPayment.useMutation();
  const { mutateAsync: releaseBooking } = api.eventPayment.releasePendingBooking.useMutation();
  const queryClient = useQueryClient();
  // A released booking no longer uses its member seat: look the trip's emails up again
  const releasePendingBooking = async (input: { clientSecret: string }) => {
    const result = await releaseBooking(input);
    if (result.released) await queryClient.invalidateQueries({ queryKey: [MEMBERSHIP_LOOKUP_KEY, id] });
    return result;
  };

  // A booking this tab left by reloading or going back (not "Avbryt") still holds its seats, and
  // with them a member's member seat. Give them back as soon as the form is open again, and wait
  // for that before booking, so the new booking gets member price.
  const releaseLeftBooking = async (eventId: string) => {
    const clientSecret = readPendingTripBooking(eventId);
    if (!clientSecret) return;
    try {
      // Already paid or being paid: Stripe refuses and the booking stands
      await releasePendingBooking({ clientSecret });
      forgetPendingTripBooking(eventId);
    } catch (error) {
      // Kept for the next try; the booking still gives its seats back after its hold
      captureException(error);
    }
  };
  const releaseOnOpen = useRef<Promise<void> | null>(null);
  useEffect(() => {
    if (id) releaseOnOpen.current = releaseLeftBooking(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const firstAvailableBus = awayGame?.buses.find((bus) => bus.availableSeats > 0);
  const isTrain = !!awayGame && isTrainEvent(awayGame);
  const transport = getTransportLabels(isTrain);
  const { user } = useAppSession();
  const form = useForm<z.infer<typeof eventSignupSchema>>({
    resolver: zodResolver(eventSignupSchema),
    defaultValues: {
      participants: [
        {
          firstName: user?.firstName ?? '',
          lastName: user?.lastName ?? '',
          email: user?.email ?? '',
          phone: user?.phone ?? '',
          youth: false,
          busId: firstAvailableBus?.id ?? '',
          note: '',
          // Train trips have no rules to accept
          consent: isTrain,
        }
      ],
    }
  });

  const passengers = useFieldArray({
    control: form.control,
    name: 'participants',
    rules: {
      minLength: 1,
    },
  });
  const [modalOpen, setModalOpen] = useState(false);

  // The session can arrive after the form mounted: fill only what is still empty
  const prefilled = useRef(false);
  useEffect(() => {
    if (!user || prefilled.current) return;
    prefilled.current = true;
    const account = { firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phone ?? '' };
    for (const key of ['firstName', 'lastName', 'email', 'phone'] as const) {
      const name = `participants.0.${key}` as const;
      if (!form.getValues(name)) form.setValue(name, account[key]);
    }
  }, [user, form]);
  const formRef = useRef<HTMLFormElement>(null);

  // Member price comes from each passenger's membership, looked up by email. A membership gives
  // member price to the first passenger with that email only, and not if it already holds a member
  // seat on this trip; the server decides the same way.
  const watched = form.watch('participants');
  const emails = watched.map((p) => p.email ?? '');
  const lookups = useMembershipLookups(emails, id);
  const firsts = firstPassengerWithEmail(emails);
  const memberSeat = lookups.map(
    (lookup, index) =>
      firsts[index] === index && lookup.state === 'known' && lookup.member && !lookup.usedOnTrip
  );

  // "Ungdom" follows a youth membership until the booker sets the box themselves. Keyed by field
  // id, so removing a passenger doesn't move a choice to the passenger after it.
  const autoYouth = useRef(new Set<string>());
  const youthSetByBooker = useRef(new Set<string>());
  useEffect(() => {
    passengers.fields.forEach((passengerField, index) => {
      const lookup = lookups[index];
      if (firsts[index] !== index || lookup?.state !== 'known') return;
      if (youthSetByBooker.current.has(passengerField.id)) return;
      const name = `participants.${index}.youth` as const;
      if (lookup.youth && !form.getValues(name)) {
        form.setValue(name, true);
        autoYouth.current.add(passengerField.id);
      } else if (!lookup.youth && autoYouth.current.has(passengerField.id)) {
        form.setValue(name, false);
        autoYouth.current.delete(passengerField.id);
      }
    });
  });

  if (!id) return null
  if (isLoading) return null;
  if (!awayGame) return null;

  const totalPrice = watched.reduce((acc, { youth }, index) => {
    return acc + getParticipantPrice(memberSeat[index] ?? false, !!youth, awayGame);
  }, 0);

  const handleSubmit = async ({ participants }: z.infer<typeof eventSignupSchema>) => {
    setModalOpen(true);

    const fullBusses = awayGame.buses.filter((bus) => {
      const participantsOnBus = participants.filter((p) => p.busId === bus.id);
      if (participantsOnBus.length === 0) return false;
      return bus.availableSeats < participantsOnBus.length;
    });

    if (fullBusses.length > 0) {
      const busNames = fullBusses.map((bus) => bus.name).join(", ");
      toast.error(`${busNames} har för få platser, ${transport.chooseAnother}.`);
      setModalOpen(false);
      return;
    }

    try {
      // Wait for the release started on open, then try again if it failed
      await releaseOnOpen.current;
      await releaseLeftBooking(id);
      const booking = await createPaymentIntent({
        participants,
        eventId: id,
      });
      if (booking.clientSecret) rememberPendingTripBooking(id, booking.clientSecret);
    } catch (error) {
      if (error instanceof TRPCClientError) {
        setModalOpen(false);
        if (error.message === 'BUS_FULL') {
          toast.error(`${transport.someFull}, ${transport.chooseAnother}`);
          return;
        }
        captureException(error);
        toast.error("Något gick fel, försök igen!");
      }
    }
  }

  return (
    <>
      {payment?.clientSecret && (
        <Elements key={payment.clientSecret} stripe={stripePromise} options={{ clientSecret: payment.clientSecret, appearance: { theme: 'night' }, locale: 'sv' }}>
          <StripeWidget
            isOpen={modalOpen}
            onClose={() => {
              setModalOpen(false);
              // Give the seats back; paying again creates a new booking
              forgetPendingTripBooking(id);
              if (payment.clientSecret) {
                releasePendingBooking({ clientSecret: payment.clientSecret }).catch(captureException);
              }
            }}
            clientSecret={payment.clientSecret}
            // The server's total: it has the final say on member price
            title={`${awayGame.name}: ${payment.total} kr`}
            subTitle={`${passengers.fields.length} passagerare`}
          />
        </Elements>
      )}
      <Card>
        <CardContent className="pt-4">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} ref={formRef} className="space-y-4">
              {passengers.fields.map((passengerField, index) => {
                return (
                  <div key={`passenger-${index}`} className={twMerge("space-y-2", index > 0 ? 'border-t pt-4' : '')}>
                    <div className='flex flex-row justify-between items-center'>
                      <h2 className="text-xl">Passagerare {index + 1}</h2>
                      {index > 0 && (
                        <Button variant="link" className='text-destructive w-fit' type="button" onClick={() => passengers.remove(index)}>Ta bort</Button>
                      )}
                    </div>
                    <FormField
                      control={form.control}
                      name={`participants.${index}.firstName`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Förnamn</FormLabel>
                          <FormControl>
                            <Input placeholder="Förnamn..." {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`participants.${index}.lastName`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Efternamn</FormLabel>
                          <FormControl>
                            <Input placeholder="Efternamn..." {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`participants.${index}.email`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email</FormLabel>
                          <FormControl>
                            <Input placeholder="Email..." {...field} />
                          </FormControl>
                          <FormMessage />
                          <MembershipLine
                            lookup={lookups[firsts[index] ?? index] ?? { state: 'idle' }}
                            sharedWith={firsts[index] !== undefined && firsts[index] !== index ? firsts[index] + 1 : null}
                          />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`participants.${index}.phone`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Mobilnumber</FormLabel>
                          <FormControl>
                            <Input placeholder="Mobil..." {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`participants.${index}.busId`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{transport.label}</FormLabel>
                          <Select defaultValue={firstAvailableBus?.id} onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder={transport.selectPlaceholder} />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {awayGame.buses.map((bus) => (
                                <SelectItem key={bus.id} value={bus.id} disabled={bus.availableSeats <= 0}>
                                  {bus.name} {bus.availableSeats > 0 ? `(${bus.seats-bus.availableSeats}/${bus.seats})` : '(Fullbokad)'}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField 
                      control={form.control}
                      name={`participants.${index}.note`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Övrigt</FormLabel>
                          <FormControl>
                            <Textarea placeholder="T.ex endast hem..." {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`participants.${index}.youth`}
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-center space-x-3 space-y-0 rounded-md py-2">
                          <FormControl>
                            <Checkbox
                              onCheckedChange={(checked) => {
                                youthSetByBooker.current.add(passengerField.id);
                                field.onChange(checked);
                              }}
                              checked={field.value}
                            />
                          </FormControl>
                          <div>
                            <FormLabel>
                              Ungdom (t.o.m. året man fyller 20)
                            </FormLabel>
                            <FormMessage />
                          </div>
                        </FormItem>
                      )}
                    />
                    {!isTrain && (
                      <FormField
                        control={form.control}
                        name={`participants.${index}.consent`}
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center space-x-3 space-y-0 rounded-md py-2">
                            <FormControl>
                              <Checkbox onCheckedChange={field.onChange} checked={field.value} />
                            </FormControl>
                            <div>
                              <FormLabel>
                                Jag har läst & förstått reglerna kring bussresorna
                              </FormLabel>
                              <FormMessage />
                            </div>
                          </FormItem>
                        )}
                      />
                    )}
                  </div>
                )
              })}
              <div className="flex flex-col space-y-4">
                <Button
                  type="button"
                  onClick={() => {
                    passengers.append({
                      firstName: '',
                      lastName: '',
                      email: '',
                      phone: '',
                      youth: false,
                      busId: firstAvailableBus?.id ?? '',
                      consent: isTrain,
                    });
                  }}
                >
                  Lägg till passagerare
                </Button>
                <Button disabled={form.formState.isSubmitting || modalOpen} type="submit">Anmäl</Button>
                {!!form.formState.errors?.participants?.length && (
                  <div className='text-destructive'>
                    Kolla att du fyllt i alla uppgifter korrekt
                  </div>
                )}
                <p className="text-center">Summa: {totalPrice} kr</p>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </>
  );
}