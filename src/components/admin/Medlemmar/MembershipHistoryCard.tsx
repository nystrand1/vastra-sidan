import { type MembershipHistoryRow } from "~/server/utils/admin/getMemberDetails";
import { formatSwedishDate, TYPE_CHIP, typeLabel } from "~/utils/adminMembers";

export const MembershipHistoryCard = ({ history }: { history: MembershipHistoryRow[] }) => (
  <section
    aria-labelledby="member-history-heading"
    className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
  >
    <h3 id="member-history-heading" className="text-xl font-semibold">
      Medlemskap och betalningar
    </h3>
    {history.length === 0 ? (
      <p className="text-sm text-slate-400">Inga medlemskap.</p>
    ) : (
      <>
        <div className="hidden rounded-md border border-slate-600 md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-600 text-slate-400">
              <tr>
                <th className="p-3 font-medium">Medlemskap</th>
                <th className="p-3 font-medium">Typ</th>
                <th className="p-3 font-medium">Betalning</th>
                <th className="p-3 font-medium">Datum</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.membershipId} className="border-b border-slate-700 last:border-b-0">
                  <td className="p-3">{row.name}</td>
                  <td className="p-3">
                    <span className={TYPE_CHIP[row.type]}>{typeLabel(row.type)}</span>
                  </td>
                  <td className="p-3">{row.payment}</td>
                  <td className="p-3">{formatSwedishDate(row.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="flex flex-col gap-2 md:hidden">
          {history.map((row) => (
            <li
              key={row.membershipId}
              className="flex flex-col gap-1 rounded-lg border border-slate-700 bg-slate-900 p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{row.name}</span>
                <span className={TYPE_CHIP[row.type]}>{typeLabel(row.type)}</span>
              </div>
              <span className="break-words text-sm">{row.payment}</span>
              <span className="text-sm text-slate-400">{formatSwedishDate(row.date)}</span>
            </li>
          ))}
        </ul>
      </>
    )}
    <p className="text-sm text-slate-400">Alla medlemskap och återbetalningar, senaste först.</p>
  </section>
);
