import { sv } from "date-fns/locale";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { type AdminPassenger } from "./PassengerContactCard";

export const PassengerTransfers = ({
  transfers
}: {
  transfers: NonNullable<AdminPassenger>["transfers"];
}) => {
  if (transfers.length === 0) return null;

  return (
    <section
      aria-labelledby="passenger-transfers-heading"
      className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4"
    >
      <h3 id="passenger-transfers-heading" className="text-xl font-semibold">
        Överlåtelser
      </h3>
      <ul className="flex flex-col gap-3">
        {transfers.map((transfer, index) => (
          <li key={index} className="flex flex-col gap-1 text-sm">
            <span className="text-slate-400">
              {formatSwedishTime(transfer.createdAt, "d MMM yyyy", { locale: sv }).replace(".", "")} kl.{" "}
              {formatSwedishTime(transfer.createdAt, "HH:mm")}
            </span>
            <span className="break-words">
              {transfer.fromName} {transfer.fromEmail} → {transfer.toName} {transfer.toEmail}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};
