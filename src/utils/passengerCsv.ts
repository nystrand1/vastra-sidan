import { compareBusNames } from "~/utils/adminTrips";
import { csvField } from "./csv";

export type CsvPassenger = {
  name: string;
  email: string;
  phone: string;
  member: boolean;
  youth: boolean;
  bus?: string | null;
  note?: string | null;
};

const HEADER = "Namn,Email,Telefon,Medlem,Ungdom,Buss,Övrigt";

const yesNo = (value: boolean) => (value ? "Ja" : "Nej");

export const buildPassengerCsv = (passengers: CsvPassenger[]): string => {
  const rows = [...passengers]
    .sort((a, b) => compareBusNames(a.bus ?? "", b.bus ?? "") || a.name.localeCompare(b.name, "sv"))
    .map((p) =>
      [
        p.name,
        p.email,
        `'${p.phone}`,
        yesNo(p.member),
        yesNo(p.youth),
        p.bus ?? "",
        p.note ?? ""
      ]
        .map(csvField)
        .join(",")
    );
  return [HEADER, ...rows].join("\n");
};

export { downloadCsv } from "./csv";
