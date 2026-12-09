import { compareBusNames } from "~/utils/adminTrips";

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

const field = (value: string) => (/[,"\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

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
        .map(field)
        .join(",")
    );
  return [HEADER, ...rows].join("\n");
};

export const downloadCsv = (content: string, fileName: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
