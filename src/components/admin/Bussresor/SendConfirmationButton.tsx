import { MailIcon } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "~/components/ui/button";
import { api } from "~/utils/api";

export const SendConfirmationButton = ({
  participantId,
  disabled,
  className
}: {
  participantId: string;
  disabled: boolean;
  className?: string;
}) => {
  const { mutateAsync: sendConfirmationEmail, isPending } = api.admin.sendParticipantEmail.useMutation();

  const handleSend = async () => {
    try {
      await toast.promise(sendConfirmationEmail({ id: participantId }), {
        loading: "Skickar bekräftelsemail...",
        success: "Bekräftelsemail skickat!",
        error: "Något gick fel, försök igen senare."
      });
    } catch {
      // The error toast is already shown by toast.promise.
    }
  };

  return (
    <Button
      type="button"
      size="lg"
      className={className}
      onClick={handleSend}
      disabled={disabled || isPending}
    >
      <MailIcon />
      Skicka bekräftelsemail
    </Button>
  );
};
