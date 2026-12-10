export const csvField = (value: string) =>
  /[,"\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export const downloadCsv = (content: string, fileName: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
