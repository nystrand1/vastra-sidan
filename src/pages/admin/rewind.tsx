import { type inferRouterOutputs } from "@trpc/server";
import Link from "next/link";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { Role, SiriusTeam, Sport } from "~/generated/prisma/browser";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import { Label } from "~/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { type AppRouter } from "~/server/api/root";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

type TripRow = inferRouterOutputs<AppRouter>["admin"]["getRewindTrips"][number];

const sportName: Record<Sport, string> = { [Sport.FOOTBALL]: "Fotboll", [Sport.BANDY]: "Bandy" };

const score = (match: NonNullable<TripRow["match"]>) =>
  match.siriusGoals === null || match.opponentGoals === null
    ? "ej spelad"
    : `${match.homeTeam} - ${match.awayTeam}`;

const result = (match: NonNullable<TripRow["match"]>) =>
  match.siriusGoals === null ? "" : ` (Sirius ${match.siriusGoals}-${match.opponentGoals})`;

/** Picks a match for one trip from Sirius matches within three days of departure. */
const MatchPicker = ({ eventId, onPicked }: { eventId: string; onPicked: (matchId: string) => void }) => {
  const { data: candidates, isLoading } = api.admin.getSiriusMatchCandidates.useQuery({ eventId });
  if (isLoading) return <p className="text-sm">Laddar matcher...</p>;
  if (!candidates?.length) return <p className="text-sm">Inga Sirius-matcher inom tre dagar</p>;
  return (
    <select
      className="rounded-md border bg-background p-1 text-base md:text-sm"
      defaultValue=""
      onChange={(e) => e.target.value && onPicked(e.target.value)}
    >
      <option value="" disabled>
        Välj match...
      </option>
      {candidates.map((m) => (
        <option key={m.id} value={m.id}>
          {formatSwedishTime(m.kickoff, "yyyy-MM-dd HH:mm")} {m.homeTeam} - {m.awayTeam} ({sportName[m.sport]}
          {m.team === SiriusTeam.WOMEN ? ", dam" : ""})
        </option>
      ))}
    </select>
  );
};

const TripActions = ({ trip, onChanged }: { trip: TripRow; onChanged: () => Promise<unknown> }) => {
  const [picking, setPicking] = useState(false);
  const { mutateAsync: linkTrip, isPending } = api.admin.linkTrip.useMutation();
  const link = async (input: { siriusMatchId: string | null; sport: Sport | null }) => {
    try {
      await linkTrip({ eventId: trip.eventId, ...input });
      setPicking(false);
      await onChanged();
      toast.success("Sparat");
    } catch {
      toast.error("Kunde inte spara");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {picking ? (
        <MatchPicker eventId={trip.eventId} onPicked={(id) => void link({ siriusMatchId: id, sport: null })} />
      ) : (
        <Button size="sm" variant="outline" className="w-auto" disabled={isPending} onClick={() => setPicking(true)}>
          Välj match
        </Button>
      )}
      {Object.values(Sport).map((sport) => (
        <Button key={sport} size="sm" variant="outline" className="w-auto" disabled={isPending} onClick={() => void link({ siriusMatchId: null, sport })}>
          {sportName[sport]}
        </Button>
      ))}
      {trip.manual && (
        <Button size="sm" variant="ghost" className="w-auto" disabled={isPending} onClick={() => void link({ siriusMatchId: null, sport: null })}>
          Återställ
        </Button>
      )}
    </div>
  );
};

export default function AdminRewind() {
  const { user } = useAppSession();
  const [onlyUnmatched, setOnlyUnmatched] = useState(true);
  const { data: trips, refetch } = api.admin.getRewindTrips.useQuery(undefined, {
    enabled: !!user && user.role === Role.ADMIN,
    staleTime: 0
  });

  if (!trips) {
    return <p className="text-center">Laddar...</p>;
  }
  const shown = onlyUnmatched ? trips.filter((t) => !t.sport || t.missingDistance) : trips;

  return (
    <Card>
      <CardHeader className="space-y-2">
        <p className="text-3xl">Året som gått: resor</p>
        <p className="text-sm">
          Resor utan match eller sport räknas inte i någon återblick. Välj matchen, eller bara sporten för en resa som
          saknar match (t.ex. Europa). Matcher och kopplingar uppdateras varje natt.
        </p>
        <p className="text-sm">
          <Link href="/aret-som-gatt" className="underline">
            Förhandsgranska Året som gått
          </Link>{" "}
          (admins ser alla återblickar, även innan de öppnar för medlemmar).
        </p>
        <div className="flex items-center gap-2">
          <Checkbox id="only-unmatched" checked={onlyUnmatched} onCheckedChange={(c) => setOnlyUnmatched(c === true)} />
          <Label htmlFor="only-unmatched">Bara resor som behöver åtgärdas ({trips.filter((t) => !t.sport || t.missingDistance).length})</Label>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Resa</TableHead>
              <TableHead>Avgång</TableHead>
              <TableHead>Match</TableHead>
              <TableHead>Sport</TableHead>
              <TableHead>Ändra</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((trip) => (
              <TableRow key={trip.eventId}>
                <TableCell>{trip.name}</TableCell>
                <TableCell>{formatSwedishTime(trip.date, "yyyy-MM-dd")}</TableCell>
                <TableCell>
                  {trip.match ? `${score(trip.match)}${result(trip.match)}` : "Ingen match"}
                  {trip.manual && <Badge className="ml-2" variant="secondary">Manuell</Badge>}
                </TableCell>
                <TableCell>
                  {trip.sport ? sportName[trip.sport] : `Ej kopplad (förslag: ${sportName[trip.suggestedSport!]})`}
                  {trip.missingDistance && <Badge className="ml-2" variant="destructive">Avstånd saknas</Badge>}
                </TableCell>
                <TableCell>
                  <TripActions trip={trip} onChanged={refetch} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
