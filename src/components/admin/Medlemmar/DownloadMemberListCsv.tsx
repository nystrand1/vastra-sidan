import { DownloadIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import type { MemberListRow } from "~/server/utils/admin/memberList";
import { buildMemberCsv } from "~/utils/adminMembers";
import { downloadCsv } from "~/utils/csv";

export const DownloadMemberListCsv = ({
  rows,
  className,
  disabled
}: {
  rows: MemberListRow[];
  className?: string;
  disabled?: boolean;
}) => {
  const handleClick = () => {
    const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, "sv"));
    downloadCsv(buildMemberCsv(sorted), "medlemslista.csv");
  };

  return (
    <Button variant="outline" className={cn("h-11 w-fit", className)} onClick={handleClick} disabled={disabled}>
      <DownloadIcon className="h-4 w-4" />
      Ladda ner medlemslista
    </Button>
  );
};
