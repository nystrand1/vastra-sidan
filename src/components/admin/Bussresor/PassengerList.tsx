import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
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
import { useEffect, useMemo, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { compareBusNames, isFull, type AdminBus } from "~/utils/adminTrips";
import { type RouterOutputs } from "~/utils/api";
import { formatSwedishTime } from "~/utils/formatSwedishTime";

export type TripPassenger = RouterOutputs["admin"]["getEvent"]["participants"][number];

const PAGE_SIZE = 25;
const ALL_BUSES = "all";

type SortId = "name" | "bus" | "type" | "booked";
type Sort = { id: SortId; desc: boolean };

const DEFAULT_SORT: Sort = { id: "bus", desc: false };

const SORT_OPTIONS: { value: string; label: string; sort: Sort }[] = [
  { value: "bus-asc", label: "Buss", sort: { id: "bus", desc: false } },
  { value: "name-asc", label: "Namn A–Ö", sort: { id: "name", desc: false } },
  { value: "type-asc", label: "Medlemmar först", sort: { id: "type", desc: false } },
  { value: "booked-desc", label: "Senast anmäld", sort: { id: "booked", desc: true } },
  { value: "booked-asc", label: "Först anmäld", sort: { id: "booked", desc: false } }
];

const stripPhone = (value: string) => value.replace(/[\s-]/g, "");
const compareNames = (a: string, b: string) => a.localeCompare(b, "sv");
const typeRank = (passenger: TripPassenger) => (passenger.member ? 0 : passenger.youth ? 1 : 2);

const matchesSearch = (passenger: TripPassenger, search: string) => {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  if (passenger.name.toLowerCase().includes(query)) return true;
  if (passenger.email?.toLowerCase().includes(query)) return true;
  const phoneQuery = stripPhone(query);
  return phoneQuery !== "" && stripPhone(passenger.phone ?? "").includes(phoneQuery);
};

const columns: ColumnDef<TripPassenger>[] = [
  {
    id: "name",
    header: "Namn",
    accessorFn: (passenger) => passenger.name,
    sortingFn: (a, b) => compareNames(a.original.name, b.original.name)
  },
  {
    id: "bus",
    header: "Buss",
    accessorFn: (passenger) => passenger.bus,
    sortingFn: (a, b) => compareBusNames(a.original.bus ?? "", b.original.bus ?? ""),
    filterFn: "equalsString"
  },
  { id: "phone", header: "Telefon", enableSorting: false },
  { id: "email", header: "E-post", enableSorting: false },
  { id: "type", header: "Typ", accessorFn: typeRank },
  {
    id: "booked",
    header: "Anmäld",
    accessorFn: (passenger) => new Date(passenger.date).getTime()
  }
];

const bookedText = (passenger: TripPassenger) =>
  formatSwedishTime(passenger.date, "d MMM", { locale: sv }).replace(".", "");

const Chips = ({ passenger }: { passenger: TripPassenger }) => (
  <>
    {passenger.member && (
      <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">Medlem</span>
    )}
    {passenger.youth && (
      <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">Ungdom</span>
    )}
    {!passenger.member && !passenger.youth && <span className="text-sm text-slate-400">Vuxen</span>}
  </>
);

const PassengerLink = ({ eventId, passenger }: { eventId: string; passenger: TripPassenger }) => (
  <Link
    href={`/admin/events/${eventId}/${passenger.id}`}
    className="font-medium hover:underline"
    onClick={(event) => event.stopPropagation()}
  >
    {passenger.name}
  </Link>
);

export const PassengerList = ({
  eventId,
  passengers,
  buses,
  selectedBus,
  onSelectBus
}: {
  eventId: string;
  passengers: TripPassenger[];
  buses: AdminBus[];
  selectedBus: string | null;
  onSelectBus: (name: string | null) => void;
}) => {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [pageIndex, setPageIndex] = useState(0);

  // The tiles share the bus filter, so a change from there also goes back to page 1.
  useEffect(() => setPageIndex(0), [selectedBus]);

  // Ties fall back to name A-Z.
  const sorting: SortingState =
    sort.id === "name" ? [sort] : [sort, { id: "name", desc: false }];
  const columnFilters = useMemo(
    () => (selectedBus ? [{ id: "bus", value: selectedBus }] : []),
    [selectedBus]
  );

  const table = useReactTable({
    data: passengers,
    columns,
    state: {
      sorting,
      columnFilters,
      globalFilter: search,
      pagination: { pageIndex, pageSize: PAGE_SIZE }
    },
    autoResetPageIndex: false,
    enableSortingRemoval: false,
    getColumnCanGlobalFilter: (column) => column.id === "name",
    globalFilterFn: (row, _columnId, value: string) => matchesSearch(row.original, value),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel()
  });

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const page = pageIndex;
  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);

  useEffect(() => {
    if (pageIndex > lastPage) setPageIndex(lastPage);
  }, [pageIndex, lastPage]);

  const changeSort = (next: Sort) => {
    setSort(next);
    setPageIndex(0);
  };
  const toggleSort = (id: SortId) => {
    if (sort.id === id) changeSort({ id, desc: !sort.desc });
    else changeSort({ id, desc: id === "booked" });
  };
  const sortValue =
    SORT_OPTIONS.find((option) => option.sort.id === sort.id && option.sort.desc === sort.desc)?.value ??
    "bus-asc";
  const open = (id: string) => void router.push(`/admin/events/${eventId}/${id}`);

  return (
    <section
      aria-labelledby="passenger-list-heading"
      className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4"
    >
      <h3 id="passenger-list-heading" className="text-xl font-semibold">
        Passagerare
      </h3>

      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
        <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-2">
          <label htmlFor="passenger-bus" className="text-sm text-slate-400">
            Buss
          </label>
          <Select
            value={selectedBus ?? ALL_BUSES}
            onValueChange={(value) => onSelectBus(value === ALL_BUSES ? null : value)}
          >
            <SelectTrigger id="passenger-bus" className="h-11 w-full md:w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_BUSES}>Alla bussar ({passengers.length})</SelectItem>
              {buses.map((bus) => (
                <SelectItem key={bus.id} value={bus.name}>
                  {bus.name} ({isFull(bus) ? "full" : `${bus.passengers}/${bus.seats}`})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Input
          type="search"
          aria-label="Sök passagerare"
          placeholder="Sök namn, e-post eller telefon"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPageIndex(0);
          }}
          className="h-11 w-full md:w-72"
        />
        {selectedBus && (
          <button
            type="button"
            className="inline-flex min-h-11 w-fit items-center text-sm text-blue-300 hover:underline"
            onClick={() => onSelectBus(null)}
          >
            Visa alla bussar
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1 md:hidden">
        <label htmlFor="passenger-sort" className="text-sm text-slate-400">
          Sortera
        </label>
        <Select
          value={sortValue}
          onValueChange={(value) => {
            const option = SORT_OPTIONS.find((candidate) => candidate.value === value);
            if (option) changeSort(option.sort);
          }}
        >
          <SelectTrigger id="passenger-sort" className="h-11">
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
          const passenger = row.original;
          return (
            <li
              key={row.id}
              onClick={() => open(passenger.id)}
              className="flex cursor-pointer flex-col gap-1 rounded-lg border border-slate-700 bg-slate-900 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <PassengerLink eventId={eventId} passenger={passenger} />
                <Chips passenger={passenger} />
              </div>
              {passenger.note && <p className="text-sm text-orange-300">{passenger.note}</p>}
              <p className="text-sm text-slate-400">
                {passenger.bus}
                {passenger.phone && ` · ${passenger.phone}`}
              </p>
              <p className="text-sm text-slate-400">
                {passenger.email && <span className="[overflow-wrap:anywhere]">{passenger.email} · </span>}
                <span className="whitespace-nowrap">anmäld {bookedText(passenger)}</span>
              </p>
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && (
        <p className="py-4 text-center text-slate-400 md:hidden">Inga passagerare matchar.</p>
      )}

      <div className="hidden rounded-md border border-slate-600 md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {table.getHeaderGroups()[0]?.headers.map((header) => {
                const id = header.column.id as SortId;
                if (!header.column.getCanSort()) {
                  return (
                    <TableHead key={header.id}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  );
                }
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
              const passenger = row.original;
              return (
                <TableRow key={row.id} className="cursor-pointer" onClick={() => open(passenger.id)}>
                  <TableCell>
                    <PassengerLink eventId={eventId} passenger={passenger} />
                    {passenger.note && (
                      <p className="text-xs text-orange-300">{passenger.note}</p>
                    )}
                  </TableCell>
                  <TableCell>{passenger.bus}</TableCell>
                  <TableCell className="whitespace-nowrap">{passenger.phone}</TableCell>
                  <TableCell className="break-all">{passenger.email}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1">
                      <Chips passenger={passenger} />
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{bookedText(passenger)}</TableCell>
                </TableRow>
              );
            })}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-16 text-center text-slate-400">
                  Inga passagerare matchar.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-slate-400">
          Visar {from}–{to} av {total}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            className="h-11 w-fit"
            disabled={page === 0}
            onClick={() => setPageIndex(Math.max(0, page - 1))}
          >
            Föregående
          </Button>
          <Button
            variant="outline"
            className="h-11 w-fit"
            disabled={page >= lastPage}
            onClick={() => setPageIndex(Math.min(lastPage, page + 1))}
          >
            Nästa
          </Button>
        </div>
      </div>
    </section>
  );
};
