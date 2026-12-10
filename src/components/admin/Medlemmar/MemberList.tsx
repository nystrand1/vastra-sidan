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
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import type { MemberListRow } from "~/server/utils/admin/memberList";
import { TYPE_CHIP, TYPE_ORDER, formatSwedishDate, typeLabel } from "~/utils/adminMembers";

const PAGE_SIZE = 25;

type SortId = "name" | "type" | "becameMemberAt";
type Sort = { id: SortId; desc: boolean };

const DEFAULT_SORT: Sort = { id: "name", desc: false };

const SORT_OPTIONS: { value: string; label: string; sort: Sort }[] = [
  { value: "name-asc", label: "Namn A–Ö", sort: { id: "name", desc: false } },
  { value: "since-desc", label: "Senast blev medlem", sort: { id: "becameMemberAt", desc: true } },
  { value: "since-asc", label: "Först blev medlem", sort: { id: "becameMemberAt", desc: false } },
  { value: "type-asc", label: "Typ", sort: { id: "type", desc: false } }
];

const columns: ColumnDef<MemberListRow>[] = [
  {
    id: "name",
    header: "Namn",
    accessorFn: (row) => row.name,
    sortingFn: (a, b) => a.original.name.localeCompare(b.original.name, "sv")
  },
  {
    id: "type",
    header: "Typ",
    accessorFn: (row) => TYPE_ORDER.indexOf(row.type)
  },
  { id: "email", header: "E-post", enableSorting: false },
  { id: "phone", header: "Telefon", enableSorting: false },
  {
    id: "becameMemberAt",
    header: "Blev medlem",
    accessorFn: (row) => row.becameMemberAt?.getTime(),
    sortUndefined: "last"
  }
];

const familyLine = (row: MemberListRow) =>
  row.type === "FAMILY" && row.familyName
    ? `Familj ${row.familyName}${row.isFamilyOwner ? " · ägare" : ""}`
    : null;

const becameText = (row: MemberListRow) =>
  row.becameMemberAt ? formatSwedishDate(row.becameMemberAt) : row.type === "HONORARY" ? "Hedersmedlem" : "–";

const MemberLink = ({ row }: { row: MemberListRow }) => (
  <Link
    href={`/admin/members/${row.id}`}
    className="font-medium hover:underline"
    onClick={(event) => event.stopPropagation()}
  >
    {row.name}
  </Link>
);

export const MemberList = ({
  rows,
  searching,
  toolbar,
  resetKey
}: {
  rows: MemberListRow[];
  searching: boolean;
  toolbar: ReactNode;
  resetKey: string;
}) => {
  const router = useRouter();
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [pageIndex, setPageIndex] = useState(0);

  useEffect(() => setPageIndex(0), [resetKey]);

  // Ties fall back to name A-Z.
  const sorting: SortingState = sort.id === "name" ? [sort] : [sort, { id: "name", desc: false }];

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, pagination: { pageIndex, pageSize: PAGE_SIZE } },
    autoResetPageIndex: false,
    enableSortingRemoval: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel()
  });

  const pageRows = table.getRowModel().rows;
  const total = rows.length;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const from = total === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const to = Math.min(total, (pageIndex + 1) * PAGE_SIZE);

  useEffect(() => {
    if (pageIndex > lastPage) setPageIndex(lastPage);
  }, [pageIndex, lastPage]);

  const changeSort = (next: Sort) => {
    setSort(next);
    setPageIndex(0);
  };
  const toggleSort = (id: SortId) => {
    if (sort.id === id) changeSort({ id, desc: !sort.desc });
    else changeSort({ id, desc: false });
  };
  const sortValue =
    SORT_OPTIONS.find((option) => option.sort.id === sort.id && option.sort.desc === sort.desc)?.value ??
    "name-asc";
  const open = (id: string) => void router.push(`/admin/members/${id}`);

  return (
    <section
      aria-labelledby="member-list-heading"
      className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
    >
      <h3 id="member-list-heading" className="text-xl font-semibold">
        Medlemslista
      </h3>

      {toolbar}

      <div className="flex flex-col gap-1 md:hidden">
        <label htmlFor="member-sort" className="text-sm text-slate-400">
          Sortera
        </label>
        <Select
          value={sortValue}
          onValueChange={(value) => {
            const option = SORT_OPTIONS.find((candidate) => candidate.value === value);
            if (option) changeSort(option.sort);
          }}
        >
          <SelectTrigger id="member-sort" className="h-11">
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
        {pageRows.map((tableRow) => {
          const row = tableRow.original;
          const family = familyLine(row);
          return (
            <li
              key={tableRow.id}
              onClick={() => open(row.id)}
              className="flex cursor-pointer flex-col gap-1 rounded-lg border border-slate-700 bg-slate-900 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <MemberLink row={row} />
                <span className={TYPE_CHIP[row.type]}>{typeLabel(row.type)}</span>
              </div>
              {family && <p className="text-sm text-slate-400">{family}</p>}
              <p className="text-sm text-slate-400 [overflow-wrap:anywhere]">
                {[row.email, row.phone].filter(Boolean).join(" · ")}
              </p>
              <p className="text-sm text-slate-400">
                {row.becameMemberAt
                  ? `Blev medlem ${becameText(row)}`
                  : row.type === "HONORARY"
                    ? "Hedersmedlem"
                    : "Ingen betalning hittad"}
              </p>
            </li>
          );
        })}
      </ul>
      {pageRows.length === 0 && (
        <p className="py-4 text-center text-slate-400 md:hidden">Inga medlemmar matchar.</p>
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
            {pageRows.map((tableRow) => {
              const row = tableRow.original;
              const family = familyLine(row);
              return (
                <TableRow key={tableRow.id} className="cursor-pointer" onClick={() => open(row.id)}>
                  <TableCell>
                    <MemberLink row={row} />
                    {family && <p className="text-xs text-slate-400">{family}</p>}
                  </TableCell>
                  <TableCell>
                    <span className={TYPE_CHIP[row.type]}>{typeLabel(row.type)}</span>
                  </TableCell>
                  <TableCell className="break-all">{row.email}</TableCell>
                  <TableCell className="whitespace-nowrap">{row.phone}</TableCell>
                  <TableCell className="whitespace-nowrap">{becameText(row)}</TableCell>
                </TableRow>
              );
            })}
            {pageRows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-16 text-center text-slate-400">
                  Inga medlemmar matchar.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-slate-400">
          {searching
            ? total === 1
              ? "1 träff"
              : `${total} träffar`
            : `Visar ${from}–${to} av ${total}`}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            className="h-11 w-fit"
            disabled={pageIndex === 0}
            onClick={() => setPageIndex(Math.max(0, pageIndex - 1))}
          >
            Föregående
          </Button>
          <Button
            variant="outline"
            className="h-11 w-fit"
            disabled={pageIndex >= lastPage}
            onClick={() => setPageIndex(Math.min(lastPage, pageIndex + 1))}
          >
            Nästa
          </Button>
        </div>
      </div>
    </section>
  );
};
