import { keepPreviousData } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AddHonoraryMemberDialog } from "~/components/admin/Medlemmar/AddHonoraryMemberDialog";
import { DownloadMemberListCsv } from "~/components/admin/Medlemmar/DownloadMemberListCsv";
import { MemberList } from "~/components/admin/Medlemmar/MemberList";
import { MemberOverview, type TypeFilter } from "~/components/admin/Medlemmar/MemberOverview";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "~/components/ui/select";
import { cn } from "~/lib/utils";
import { Role } from "~/generated/prisma/browser";
import { memberMatchesSearch } from "~/utils/adminMembers";
import { api } from "~/utils/api";
import { useAppSession } from "~/utils/authClient";
import { type MemberListView } from "~/utils/zodSchemas";

const parseView = (value: string): MemberListView => {
  if (value.startsWith("season:")) return { kind: "season", wordpressId: value.slice("season:".length) };
  if (value.startsWith("notRenewed:"))
    return { kind: "notRenewed", wordpressId: value.slice("notRenewed:".length) };
  return { kind: "active" };
};

export default function AdminMembers() {
  const { user } = useAppSession();
  const enabled = !!user && user.role === Role.ADMIN;
  const [viewValue, setViewValue] = useState("active");
  const [type, setType] = useState<TypeFilter>("ALL");
  const [query, setQuery] = useState("");

  const { data: seasons, isError: seasonsError } = api.admin.getMemberSeasons.useQuery(undefined, {
    enabled,
    staleTime: 0
  });
  const view = useMemo(() => parseView(viewValue), [viewValue]);
  const {
    data: viewRows,
    isError: listError,
    isPlaceholderData
  } = api.admin.getMemberList.useQuery(view, {
    enabled,
    staleTime: 0,
    placeholderData: keepPreviousData
  });

  const rows = useMemo(() => {
    const byType = (viewRows ?? []).filter((row) => type === "ALL" || row.type === type);
    return byType.filter((row) => memberMatchesSearch(row, query));
  }, [viewRows, type, query]);

  if (seasonsError) {
    return <p className="text-center">Något gick fel, försök igen senare.</p>;
  }
  if (!seasons) {
    return <p className="text-center">Laddar...</p>;
  }

  const lastEnded = seasons.find((season) => season.ended);
  const viewLabel =
    view.kind === "active"
      ? "Aktiva medlemskap"
      : view.kind === "season"
        ? (seasons.find((season) => season.wordpressId === view.wordpressId)?.name ?? "Säsong")
        : `Har inte förnyat efter ${
            seasons.find((season) => season.wordpressId === view.wordpressId)?.name ?? "säsongen"
          }`;

  const actions = (
    <>
      <DownloadMemberListCsv rows={rows} className="w-full md:w-fit" disabled={isPlaceholderData} />
      <AddHonoraryMemberDialog triggerClassName="w-full md:w-fit" />
    </>
  );

  const toolbar = (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
      <div className="flex flex-col gap-1">
        <label htmlFor="member-search" className="text-sm text-slate-400">
          Sök
        </label>
        <Input
          id="member-search"
          type="search"
          placeholder="Namn, e-post eller telefon"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-11 w-full md:w-72"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="member-view" className="text-sm text-slate-400">
          Visa
        </label>
        <Select value={viewValue} onValueChange={setViewValue}>
          <SelectTrigger id="member-view" className="h-11 w-full md:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Aktiva medlemmar</SelectItem>
            {seasons.map((season) => (
              <SelectItem key={season.wordpressId} value={`season:${season.wordpressId}`}>
                {season.name}
              </SelectItem>
            ))}
            {lastEnded && (
              <SelectItem value={`notRenewed:${lastEnded.wordpressId}`}>
                Har inte förnyat efter {lastEnded.name}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-10">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-2">
          <nav aria-label="Brödsmulor" className="text-sm text-slate-400">
            <Link href="/admin" className="hover:underline">
              Admin
            </Link>{" "}
            / <span aria-current="page">Medlemmar</span>
          </nav>
          <h2 className="text-3xl">Medlemsregister</h2>
          <p className="text-sm text-slate-400">{viewLabel}</p>
        </div>
        <div className="hidden gap-2 md:flex">{actions}</div>
      </div>

      {viewRows ? (
        <div
          className={cn("flex flex-col gap-6 transition-opacity", isPlaceholderData && "opacity-60")}
          aria-busy={isPlaceholderData}
        >
          <MemberOverview rows={viewRows} viewLabel={viewLabel} type={type} onTypeChange={setType}>
            {/* Honorary first on mobile. */}
            <AddHonoraryMemberDialog triggerClassName="w-full" />
            <DownloadMemberListCsv rows={rows} className="w-full" disabled={isPlaceholderData} />
          </MemberOverview>

          <MemberList
            rows={rows}
            searching={query.trim() !== ""}
            toolbar={toolbar}
            resetKey={`${viewValue}|${type}|${query}`}
          />
        </div>
      ) : (
        <section className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4">
          {toolbar}
          <p className="py-4 text-center text-slate-400">
            {listError ? "Något gick fel, försök igen senare." : "Laddar..."}
          </p>
        </section>
      )}
    </div>
  );
}
