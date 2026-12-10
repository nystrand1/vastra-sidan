import { zodResolver } from "@hookform/resolvers/zod";
import { captureException } from "@sentry/nextjs";
import { TRPCClientError } from "@trpc/client";
import { format } from "date-fns";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "react-hot-toast";
import { type z } from "zod";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "~/components/ui/dialog";
import {
  Form,
  FormControl,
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
import { Textarea } from "~/components/ui/textarea";
import { api } from "~/utils/api";
import { BROADCAST_TOPICS, TOPIC_LABELS } from "~/utils/push";
import { pushComposeSchema } from "~/utils/zodSchemas";

type Compose = z.infer<typeof pushComposeSchema>;

const ALL_BUSES = "all";
const defaultValues: Compose = {
  title: "",
  body: "",
  path: undefined,
  audience: { type: "topic", topic: "announcements" }
};

const Counter = ({ length, max }: { length: number; max: number }) => (
  <span className={length > max ? "text-sm text-red-600" : "text-sm text-muted-foreground"}>
    {length}/{max}
  </span>
);

const errorMessage = (error: unknown) => {
  if (error instanceof TRPCClientError) {
    const code = (error.data as { code?: string } | null)?.code;
    if (code === "PRECONDITION_FAILED" || code === "NOT_FOUND") return error.message;
  }
  captureException(error);
  return "Något gick fel!";
};

export const PushComposer = () => {
  const utils = api.useUtils();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { data: trips } = api.notifications.admin.trips.useQuery();
  const { mutateAsync: send, isPending: sending } = api.notifications.admin.send.useMutation();
  const { mutateAsync: sendTest, isPending: sendingTest } =
    api.notifications.admin.sendTestToMe.useMutation();

  const form = useForm<Compose>({
    resolver: zodResolver(pushComposeSchema),
    defaultValues
  });
  const { title, body, audience } = form.watch();

  const audienceComplete = audience.type === "topic" || audience.eventId !== "";
  const { data: preview } = api.notifications.admin.preview.useQuery(
    { audience },
    { enabled: audienceComplete }
  );
  const recipientCount = audienceComplete ? preview?.recipientCount : undefined;
  const trip = audience.type === "trip" ? trips?.find((t) => t.id === audience.eventId) : undefined;

  const audienceLabel =
    audience.type === "topic"
      ? TOPIC_LABELS[audience.topic].label
      : `Resenärer: ${trip?.name ?? ""}${
          audience.busId ? `, ${trip?.buses.find((bus) => bus.id === audience.busId)?.name ?? ""}` : ""
        }`;

  const confirm = form.handleSubmit(() => setConfirmOpen(true));

  const handleSend = async () => {
    try {
      const { recipientCount: sent } = await send(form.getValues());
      toast.success(`Notisen skickas till ${sent} enheter`);
      setConfirmOpen(false);
      form.reset(defaultValues);
      await Promise.all([
        utils.notifications.admin.history.invalidate(),
        utils.notifications.admin.preview.invalidate()
      ]);
    } catch (error) {
      setConfirmOpen(false);
      toast.error(errorMessage(error));
    }
  };

  const handleTest = async () => {
    const valid = await form.trigger(["title", "body", "path"]);
    if (!valid) return;
    const { audience: _audience, ...message } = form.getValues();
    try {
      const { recipientCount: devices } = await sendTest(message);
      if (devices === 0) {
        toast.error("Du har inga enheter med notiser på.");
        return;
      }
      toast.success("Testnotis skickad till dina enheter");
      await utils.notifications.admin.history.invalidate();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={confirm} className="space-y-4">
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between">
                <FormLabel>Rubrik</FormLabel>
                <Counter length={title.length} max={50} />
              </div>
              <FormControl>
                <Input placeholder="Buss 2 är försenad" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="body"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center justify-between">
                <FormLabel>Text</FormLabel>
                <Counter length={body.length} max={150} />
              </div>
              <FormControl>
                <Textarea placeholder="Vi är ca 20 min sena till Arlanda" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="path"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Länk (valfri)</FormLabel>
              <FormControl>
                <Input
                  placeholder="https://www.vastrasidan.se/bortaresor/123"
                  {...field}
                  value={field.value ?? ""}
                  onChange={(event) => field.onChange(event.target.value || undefined)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Till</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="audienceType"
              checked={audience.type === "topic"}
              onChange={() =>
                form.setValue("audience", defaultValues.audience, { shouldValidate: true })
              }
            />
            Ämne
          </label>
          {audience.type === "topic" && (
            <Select
              value={audience.topic}
              onValueChange={(topic) =>
                form.setValue(
                  "audience",
                  { type: "topic", topic: topic as (typeof BROADCAST_TOPICS)[number] },
                  { shouldValidate: true }
                )
              }
            >
              <SelectTrigger aria-label="Ämne">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BROADCAST_TOPICS.map((topic) => (
                  <SelectItem key={topic} value={topic}>
                    {TOPIC_LABELS[topic].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="audienceType"
              checked={audience.type === "trip"}
              onChange={() =>
                form.setValue("audience", { type: "trip", eventId: "" }, { shouldValidate: true })
              }
            />
            Resenärer
          </label>
          {audience.type === "trip" && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                value={audience.eventId}
                onValueChange={(eventId) =>
                  form.setValue("audience", { type: "trip", eventId }, { shouldValidate: true })
                }
              >
                <SelectTrigger aria-label="Resa">
                  <SelectValue placeholder="Välj resa..." />
                </SelectTrigger>
                <SelectContent>
                  {trips?.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} {format(new Date(t.date), "d MMM")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {trip && (
                <Select
                  value={audience.busId ?? ALL_BUSES}
                  onValueChange={(busId) =>
                    form.setValue(
                      "audience",
                      {
                        type: "trip",
                        eventId: trip.id,
                        busId: busId === ALL_BUSES ? undefined : busId
                      },
                      { shouldValidate: true }
                    )
                  }
                >
                  <SelectTrigger aria-label="Buss">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_BUSES}>Alla bussar</SelectItem>
                    {trip.buses.map((bus) => (
                      <SelectItem key={bus.id} value={bus.id}>
                        {bus.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
        </fieldset>

        <div>
          <p className="mb-1 text-sm font-medium">Förhandsvisning</p>
          <div className="flex max-w-sm items-start gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3 shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" className="h-10 w-10 rounded" />
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Västra Sidan</p>
              <p className="break-words text-sm font-semibold">{title || "Rubrik"}</p>
              <p className="line-clamp-3 break-words text-sm">{body || "Text"}</p>
            </div>
          </div>
        </div>

        <p className="text-sm">
          {recipientCount === undefined ? "Välj mottagare" : `Når ${recipientCount} enheter`}
        </p>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            disabled={sendingTest}
            onClick={() => void handleTest()}
          >
            Skicka test till mig
          </Button>
          <Button type="submit" disabled={!audienceComplete || recipientCount === undefined}>
            Skicka
          </Button>
        </div>

        <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                Skicka till {recipientCount} enheter? ({audienceLabel})
              </DialogTitle>
              <DialogDescription>
                {title}: {body}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
                Avbryt
              </Button>
              <Button type="button" disabled={sending} onClick={() => void handleSend()}>
                Skicka
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </form>
    </Form>
  );
};
