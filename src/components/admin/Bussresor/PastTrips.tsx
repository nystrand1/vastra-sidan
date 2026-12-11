import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState
} from "@tanstack/react-table";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";
import { sv } from "date-fns/locale";
import Link from "next/link";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { cn } from "~/lib/utils";
import { compareBusNames, pastYearOptions, seatTotals, sportLabel, tripHeading } from "~/utils/adminTrips";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { SeatBar } from "./BusTile";
import { HiddenUnpublishedNote } from "./HiddenUnpublishedNote";
import { type AdminTrip } from "./UpcomingTripCard";

const PAGE_SIZE = 10;

type SortId = "title" | "date" | "buses" | "taken";
type Sort = { id: SortId; desc: boolean };

const SORT_OPTIONS: { value: string; label: string; sort: Sort }[] = [
  { value: "date-desc", label: "Datum, senaste först", sort: { id: "date", desc: true } },
  { value: "date-asc", label: "Datum, äldsta först", sort: { id: "date", desc: false } },
  { value: "title-asc", label: "Match A–Ö", sort: { id: "title", desc: false } },
  { value: "taken-desc", label: "Flest anmälda", sort: { id: "taken", desc: true } },
  { value: "buses-desc", label: "Flest bussar", sort: { id: "buses", desc: true } }
];

const takenOf = (trip: AdminTrip) => seatTotals(trip.buses).taken;
const timeOf = (trip: AdminTrip) => new Date(trip.date).getTime();

const columns: ColumnDef<AdminTrip>[] = [
  {
    id: "title",
    header: "Match",
    accessorFn: (trip) => tripHeading(trip.title),
    sortingFn: (a, b) => compareBusNames(a.original.title, b.original.title)
  },
  { id: "date", header: "Datum", accessorFn: timeOf },
  { id: "buses", header: "Bussar", accessorFn: (trip) => trip.buses.length },
  { id: "taken", header: "Anmälda", accessorFn: takenOf }
];

const dateText = (trip: AdminTrip) =>
  formatSwedishTime(trip.date, "EEEE d MMM yyyy", { locale: sv }).replace(".", "");

const busesText = (trip: AdminTrip) =>
  trip.buses.length === 1 ? "1 buss" : `${trip.buses.length} bussar`;

const Registered = ({ trip, label }: { trip: AdminTrip; label?: string }) => {
  if (trip.cancelled) return <span className="text-red-400">Inställd</span>;
  if (!trip.active) return <span className="text-amber-300">Inte publicerad</span>;
  const { taken, seats } = seatTotals(trip.buses);
  return (
    <span className="flex items-center gap-2">
      <SeatBar taken={taken} seats={seats} className="w-16 shrink-0" />
      <span className="text-sm">
        {taken}/{seats}
        {label}
      </span>
    </span>
  );
};

const TripName = ({ trip }: { trip: AdminTrip }) => {
  const sport = sportLabel(trip.sport);
  return (
    <>
      <Link
        href={`/admin/events/${trip.id}`}
        className={cn("font-medium hover:underline", !trip.active && "line-through")}
        onClick={(event) => event.stopPropagation()}
      >
        {tripHeading(trip.title)}
      </Link>
      {sport && <span className="ml-2 text-xs text-slate-400">{sport}</span>}
    </>
  );
};

export const PastTrips = ({ trips, now }: { trips: AdminTrip[]; now: Date }) => {
  const router = useRouter();
  const { years, defaultYear } = useMemo(
    () => pastYearOptions(trips.map((trip) => trip.date), now),
    [trips, now]
  );
  const [year, setYear] = useState<number | "all">(defaultYear);
  const [showUnpublished, setShowUnpublished] = useState(false);
  const [sort, setSort] = useState<Sort>({ id: "date", desc: true });
  const [pageIndex, setPageIndex] = useState(0);

  const inYear = useMemo(
    () =>
      year === "all"
        ? trips
        : trips.filter((trip) => Number(formatSwedishTime(trip.date, "yyyy")) === year),
    [trips, year]
  );
  const unpublishedCount = inYear.filter((trip) => !trip.active).length;
  const shown = useMemo(
    () => (showUnpublished ? inYear : inYear.filter((trip) => trip.active)),
    [inYear, showUnpublished]
  );

  // Ties on bus count, seats taken and name fall back to newest first.
  const sorting: SortingState =
    sort.id === "date" ? [sort] : [sort, { id: "date", desc: true }];

  const table = useReactTable({
    data: shown,
    columns,
    state: { sorting, pagination: { pageIndex, pageSize: PAGE_SIZE } },
    autoResetPageIndex: false,
    enableSortingRemoval: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel()
  });

  const rows = table.getRowModel().rows;
  const total = shown.length;
  const from = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const to = Math.min(total, (pageIndex + 1) * PAGE_SIZE);
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  const changeSort = (next: Sort) => {
    setSort(next);
    setPageIndex(0);
  };
  const toggleSort = (id: SortId) => {
    if (sort.id === id) changeSort({ id, desc: !sort.desc });
    else changeSort({ id, desc: id !== "title" });
  };
  const sortValue = SORT_OPTIONS.find(
    (option) => option.sort.id === sort.id && option.sort.desc === sort.desc
  )?.value;
  const open = (id: string) => void router.push(`/admin/events/${id}`);

  return (
    <section className="flex flex-col gap-4" aria-labelledby="past-trips-heading">
      <div className="flex items-end justify-between gap-4">
        <h3 id="past-trips-heading" className="text-xl font-semibold">
          Tidigare resor{" "}
          <span className="text-sm font-normal text-slate-400">
            {total === 1 ? "1 resa" : `${total} resor`}
          </span>
        </h3>
        {years.length > 0 && (
          <div className="flex w-36 flex-col gap-1">
            <label htmlFor="past-year" className="text-sm text-slate-400">
              År
            </label>
            <Select
              value={String(year)}
              onValueChange={(value) => {
                setYear(value === "all" ? "all" : Number(value));
                setPageIndex(0);
              }}
            >
              <SelectTrigger id="past-year" className="h-11 bg-slate-800">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {years.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
                <SelectItem value="all">Alla år</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {trips.length === 0 && <p>Inga tidigare resor.</p>}

      {trips.length > 0 && (
        <>
          <div className="flex flex-col gap-1 md:hidden">
            <label htmlFor="past-sort" className="text-sm text-slate-400">
              Sortera
            </label>
            <Select
              value={sortValue}
              onValueChange={(value) => {
                const option = SORT_OPTIONS.find((candidate) => candidate.value === value);
                if (option) changeSort(option.sort);
              }}
            >
              <SelectTrigger id="past-sort" className="h-11 bg-slate-800">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <ul className="flex flex-col gap-2 md:hidden">
            {rows.map((row) => {
              const trip = row.original;
              return (
                <li
                  key={row.id}
                  onClick={() => open(trip.id)}
                  className="flex cursor-pointer flex-col gap-1 rounded-xl bg-slate-800 p-3"
                >
                  <div>
                    <TripName trip={trip} />
                  </div>
                  <p className="text-sm text-slate-400">
                    {formatSwedishTime(trip.date, "d MMM yyyy", { locale: sv }).replace(".", "")} ·{" "}
                    {busesText(trip)}
                  </p>
                  <Registered trip={trip} label=" anmälda" />
                </li>
              );
            })}
          </ul>

          <div className="hidden rounded-xl bg-slate-800 md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {table.getHeaderGroups()[0]?.headers.map((header) => {
                    const id = header.column.id as SortId;
                    const active = sort.id === id;
                    const Icon = !active ? ArrowUpDownIcon : sort.desc ? ArrowDownIcon : ArrowUpIcon;
                    return (
                      <TableHead
                        key={header.id}
                        aria-sort={!active ? "none" : sort.desc ? "descending" : "ascending"}
                      >
                        <Button
                          variant="ghost"
                          className="h-11 w-fit bg-transparent p-0 hover:bg-transparent"
                          onClick={() => toggleSort(id)}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <Icon className="h-4 w-4" />
                        </Button>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const trip = row.original;
                  return (
                    <TableRow key={row.id} className="cursor-pointer" onClick={() => open(trip.id)}>
                      <TableCell>
                        <TripName trip={trip} />
                      </TableCell>
                      <TableCell>{dateText(trip)}</TableCell>
                      <TableCell>{trip.buses.length}</TableCell>
                      <TableCell>
                        <Registered trip={trip} />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="h-16 text-center text-slate-400">
                      Inga resor att visa.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <HiddenUnpublishedNote
              unpublishedCount={unpublishedCount}
              showing={showUnpublished}
              onToggle={() => {
                setShowUnpublished((value) => !value);
                setPageIndex(0);
              }}
            />
            <div className="ml-auto flex items-center gap-2">
              <span className="text-sm text-slate-400">
                Visar {from}–{to} av {total}
              </span>
              <Button
                variant="outline"
                className="h-11 w-fit"
                disabled={pageIndex === 0}
                onClick={() => setPageIndex((value) => Math.max(0, value - 1))}
              >
                Föregående
              </Button>
              <Button
                variant="outline"
                className="h-11 w-fit"
                disabled={pageIndex >= lastPage}
                onClick={() => setPageIndex((value) => Math.min(lastPage, value + 1))}
              >
                Nästa
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
