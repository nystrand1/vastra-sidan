import { PushComposer } from "~/components/admin/PushComposer";
import { PushHistory } from "~/components/admin/PushHistory";

export default function AdminNotiser() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 pb-10">
      <section
        aria-labelledby="push-compose-heading"
        className="flex flex-col gap-4 rounded-xl bg-slate-800 p-4"
      >
        <h2 id="push-compose-heading" className="text-xl font-semibold">
          Skicka notis
        </h2>
        <PushComposer />
      </section>
      <PushHistory />
    </div>
  );
}
