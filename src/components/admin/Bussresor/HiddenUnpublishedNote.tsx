export const HiddenUnpublishedNote = ({
  unpublishedCount,
  showing,
  onToggle
}: {
  unpublishedCount: number;
  showing: boolean;
  onToggle: () => void;
}) => {
  if (unpublishedCount === 0) return null;

  const text = showing
    ? "Opublicerade resor visas."
    : unpublishedCount === 1
      ? "1 opublicerad resa dold."
      : `${unpublishedCount} opublicerade resor dolda.`;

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
