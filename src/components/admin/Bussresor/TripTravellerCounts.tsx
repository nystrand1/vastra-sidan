import { type TripPassenger } from "./PassengerList";

const Group = ({ title, passengers }: { title: string; passengers: TripPassenger[] }) => {
  const members = passengers.filter((passenger) => passenger.member).length;
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-baseline justify-between font-medium">
        <span>{title}</span>
        <span>{passengers.length}</span>
      </p>
      <p className="flex justify-between text-sm text-slate-300">
        <span>Medlemmar</span>
        <span>{members}</span>
      </p>
      <p className="flex justify-between text-sm text-slate-300">
        <span>Icke-medlemmar</span>
        <span>{passengers.length - members}</span>
      </p>
    </div>
  );
};

export const TripTravellerCounts = ({ passengers }: { passengers: TripPassenger[] }) => (
  <section
    aria-labelledby="trip-travellers-heading"
    className="flex flex-col gap-4 rounded-xl border border-slate-700 bg-slate-800 p-4"
  >
    <h3 id="trip-travellers-heading" className="flex items-baseline justify-between text-xl font-semibold">
      <span>Resenärer</span>
      <span>{passengers.length}</span>
    </h3>
    <Group title="Vuxna" passengers={passengers.filter((passenger) => !passenger.youth)} />
    <Group title="Ungdomar" passengers={passengers.filter((passenger) => passenger.youth)} />
  </section>
);
