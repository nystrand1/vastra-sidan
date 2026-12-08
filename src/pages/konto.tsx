import { KeyRound } from "lucide-react";
import { useId, useState } from "react";
import toast from "react-hot-toast";
import Link from "next/link";
import { useRouter } from "next/router";
import Card from "~/components/atoms/CardLink/CardLink";
import { InputField } from "~/components/atoms/InputField/InputField";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "~/components/ui/dialog";
import { Role } from "~/generated/prisma/browser";
import { api } from "~/utils/api";
import { type AppSession } from "~/utils/appSession";
import { authClient, useAppSession } from "~/utils/authClient";
import { featureFlags } from "~/utils/featureFlags";
import { deviceName, passkeyLabel } from "~/utils/passkeys";
import { isProfileComplete } from "~/utils/profile";
import { passkeyNameSchema, profileSchema } from "~/utils/zodSchemas";
import LoginPage from "./loggain";

type Prefill = { firstName: string; lastName: string; phone: string } | null | undefined;

const ProfileForm = ({
  user,
  prefill,
  complete,
  refetch
}: {
  user: AppSession["user"];
  prefill: Prefill;
  complete: boolean;
  refetch: () => Promise<void>;
}) => {
  const [profile, setProfile] = useState({
    firstName: user.firstName || prefill?.firstName || "",
    lastName: user.lastName || prefill?.lastName || "",
    phone: user.phone || prefill?.phone || ""
  });
  const { mutateAsync: updateProfile } = api.user.updateProfile.useMutation();

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = profileSchema.safeParse(profile);
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => toast.error(issue.message));
      return;
    }
    await toast.promise(updateProfile(parsed.data), {
      loading: "Sparar...",
      success: "Profil uppdaterad!",
      error: "Något gick fel!"
    });
    // Reloads the session from the database, which now has the new profile.
    await refetch();
  };

  return (
    <Card title={complete ? "Profil" : "Välkommen!"} titleAsH1 className="w-full mx-auto">
      <form className="space-y-4" onSubmit={submit}>
        {!complete && <p>Fyll i dina uppgifter för att fortsätta.</p>}
        <InputField
          label="Förnamn"
          placeholder="Förnamn..."
          autoComplete="given-name"
          value={profile.firstName}
          onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
        />
        <InputField
          label="Efternamn"
          placeholder="Efternamn..."
          autoComplete="family-name"
          value={profile.lastName}
          onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
        />
        <InputField
          type="tel"
          label="Telefonnummer"
          placeholder="Telefonnummer..."
          autoComplete="tel"
          value={profile.phone}
          onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
        />
        <div>
          <InputField type="email" label="Email" value={user.email} readOnly disabled />
          <p className="mt-1 text-sm">Kontakta styrelsen för att byta email</p>
        </div>
        <Button className="w-full" type="submit">
          Spara
        </Button>
      </form>
    </Card>
  );
};

type ListedPasskey = NonNullable<ReturnType<typeof authClient.useListPasskeys>["data"]>[number];

const PasskeyRow = ({
  passkey,
  refetch
}: {
  passkey: ListedPasskey;
  refetch: () => Promise<unknown>;
}) => {
  const formId = useId();
  const { title, details } = passkeyLabel(passkey);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setName(passkey.name || title);
    setEditing(true);
  };

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const parsed = passkeyNameSchema.safeParse(name);
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => toast.error(issue.message));
      return;
    }
    if (parsed.data === passkey.name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const result = await authClient.passkey.updatePasskey({ id: passkey.id, name: parsed.data });
    setSaving(false);
    if (result.error) {
      toast.error("Något gick fel!");
      return;
    }
    setEditing(false);
    await refetch();
  };

  const remove = async () => {
    const result = await authClient.passkey.deletePasskey({ id: passkey.id });
    if (result.error) {
      toast.error("Något gick fel!");
      return;
    }
    await refetch();
  };

  return (
    // The buttons wrap under the text when the card is narrow, whatever the screen width.
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <div className="flex min-w-0 flex-[1_1_14rem] items-start gap-3">
        <KeyRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          {editing ? (
            <form id={formId} onSubmit={save}>
              <Input
                aria-label="Namn på passkey"
                className="h-9"
                value={name}
                maxLength={50}
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditing(false);
                }}
              />
            </form>
          ) : (
            <p className="font-medium break-words">{title}</p>
          )}
          {details && <p className="mt-1 text-sm text-muted-foreground">{details}</p>}
        </div>
      </div>
      {/* Separate keys, so React never reuses "Byt namn" as the submit button mid-click */}
      {editing ? (
        <div key="editing" className="flex shrink-0 gap-2 pl-8">
          <Button className="w-auto" size="sm" type="submit" form={formId} disabled={saving}>
            Spara
          </Button>
          <Button
            className="w-auto"
            size="sm"
            type="button"
            variant="outline"
            onClick={() => setEditing(false)}
          >
            Avbryt
          </Button>
        </div>
      ) : (
        <div key="viewing" className="flex shrink-0 gap-2 pl-8">
          <Button className="w-auto" size="sm" type="button" variant="outline" onClick={startEditing}>
            Byt namn
          </Button>
          <Button
            className="w-auto"
            size="sm"
            type="button"
            variant="outlineDestructive"
            onClick={remove}
          >
            Ta bort
          </Button>
        </div>
      )}
    </li>
  );
};

const Passkeys = () => {
  const router = useRouter();
  const { data: passkeys, refetch } = authClient.useListPasskeys();

  const add = async () => {
    const result = await authClient.passkey.addPasskey({ name: deviceName() });
    if (result?.error && "code" in result.error && result.error.code === "SESSION_NOT_FRESH") {
      // Adding a passkey needs a recent sign-in.
      toast.error("Logga in igen för att lägga till passkey");
      await authClient.signOut();
      await router.push("/loggain?callbackUrl=/konto");
      return;
    }
    if (result?.error) {
      toast.error("Det gick inte att lägga till passkey.");
      return;
    }
    toast.success("Passkey tillagd!");
    await refetch();
  };

  return (
    <Card title="Passkeys" className="w-full mx-auto">
      <div className="space-y-4">
        {passkeys && passkeys.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {passkeys.map((passkey) => (
              <PasskeyRow key={passkey.id} passkey={passkey} refetch={refetch} />
            ))}
          </ul>
        )}
        <Button className="w-full" onClick={add}>
          Lägg till passkey
        </Button>
      </div>
    </Card>
  );
};

const Danger = ({ showNotifications }: { showNotifications: boolean }) => {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const { mutateAsync: deleteAccount, isPending } = api.user.deleteAccount.useMutation();

  const { mutateAsync: unlinkMyDevices } = api.notifications.unlinkMyDevices.useMutation();

  const signOutEverywhere = async () => {
    try {
      // The devices stay subscribed but no longer belong to this account
      await unlinkMyDevices();
    } catch {
      toast.error("Något gick fel!");
      return;
    }
    const { error } = await authClient.revokeSessions();
    if (error) {
      toast.error("Något gick fel!");
      return;
    }
    await router.push("/");
  };

  const confirmDelete = async () => {
    try {
      await deleteAccount();
    } catch {
      toast.error("Något gick fel!");
      return;
    }
    await router.push("/");
  };

  return (
    <Card title="Konto" className="w-full mx-auto">
      <div className="space-y-4">
        {showNotifications && (
          <Button asChild className="w-full" variant="outline">
            <Link href="/notiser">Notiser</Link>
          </Button>
        )}
        <Button className="w-full" variant="outline" onClick={signOutEverywhere}>
          Logga ut på alla enheter
        </Button>
        <Button className="w-full" variant="outlineDestructive" onClick={() => setConfirming(true)}>
          Radera konto
        </Button>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Radera konto</DialogTitle>
            <DialogDescription>
              Dina bokningar och medlemskap sparas, men du kan inte längre se dem här.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Avbryt
            </Button>
            <Button variant="destructive" disabled={isPending} onClick={confirmDelete}>
              Radera konto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export const ProfilePage = () => {
  const { user, isPending, refetch } = useAppSession();
  const complete = user ? isProfileComplete(user) : true;
  const { data: prefill, isLoading: prefillLoading } = api.user.getProfilePrefill.useQuery(
    undefined,
    { enabled: !!user && !complete }
  );

  if (isPending || (user && !complete && prefillLoading)) {
    return <p className="text-center">Laddar...</p>;
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <div className="grid gap-4 grid-cols-1 md:grid-cols-2 md:items-start justify-center w-full md:w-10/12 lg:w-3/4 m-auto">
      <ProfileForm
        // Remount with fresh values after a save changes completeness.
        key={String(complete)}
        user={user}
        prefill={prefill}
        complete={complete}
        refetch={refetch}
      />
      {/* Also before the profile is complete, so a new account can still be deleted */}
      <Passkeys />
      <Danger showNotifications={featureFlags.ENABLE_NOTIFICATIONS || user.role === Role.ADMIN} />
    </div>
  );
};

export default ProfilePage;
