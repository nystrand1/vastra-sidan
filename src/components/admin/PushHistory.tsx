import { format } from "date-fns";
import { Button } from "~/components/ui/button";
import { api } from "~/utils/api";

const kindSuffix = (kind: string) => {
  if (kind === "ADMIN") return "";
  if (kind === "TEST") return " (test)";
  return " (automatisk)";
};

export const PushHistory = () => {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } =
    api.notifications.admin.history.useInfiniteQuery(
      {},
      { getNextPageParam: (last) => last.nextCursor ?? undefined }
    );
  const items = data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Skickade</h2>
      {isLoading && <p>Laddar...</p>}
      {!isLoading && items.length === 0 && <p>Inga notiser skickade ännu.</p>}
      <ul className="divide-y">
        {items.map((item) => (
          <li key={item.id} className="py-2">
            <p className="break-words">
              <span className="text-muted-foreground">
                {format(new Date(item.createdAt), "d MMM HH:mm")}
              </span>{" "}
              <span className="font-medium">{item.title}</span>{" "}
              <span className="text-muted-foreground">
                {item.audience}
                {kindSuffix(item.kind)}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              {item.recipientCount} skickade · {item.deliveredCount} levererade ·{" "}
              {item.failedCount} fel{item.finishedAt ? "" : " · skickas…"}
            </p>
          </li>
        ))}
      </ul>
      {hasNextPage && (
        <Button
          variant="outline"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          Visa fler
        </Button>
      )}
    </section>
  );
};
