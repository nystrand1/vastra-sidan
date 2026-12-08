import { PushComposer } from "~/components/admin/PushComposer";
import { PushHistory } from "~/components/admin/PushHistory";

export default function AdminNotiser() {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-8">
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">Skicka notis</h1>
        <PushComposer />
      </section>
      <PushHistory />
    </div>
  );
}
