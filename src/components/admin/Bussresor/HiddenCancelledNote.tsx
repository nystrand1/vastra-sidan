export const HiddenCancelledNote = ({
  cancelledCount,
  showing,
  onToggle
}: {
  cancelledCount: number;
  showing: boolean;
  onToggle: () => void;
}) => {
  if (cancelledCount === 0) return null;

  const text = showing
    ? "Inställda resor visas."
    : cancelledCount === 1
      ? "1 inställd resa dold."
      : `${cancelledCount} inställda resor dolda.`;

  return (
    <p className="text-sm text-slate-400">
      {text}{" "}
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex min-h-11 items-center px-1 text-blue-400 underline underline-offset-2 hover:text-blue-300"
      >
        {showing ? "Dölj" : "Visa"}
      </button>
    </p>
  );
};
