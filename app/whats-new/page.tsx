import { WHATS_NEW_ENTRIES } from "../../lib/whats-new";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

function formatIstDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

export default function WhatsNewPage() {
  return (
    <main className="mx-auto min-h-[50vh] max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-10 max-w-3xl">
        <p className="mb-2 text-sm font-bold uppercase tracking-[0.14em] text-green-800">Project notes</p>
        <h1 className="mb-4 text-3xl font-bold tracking-tight sm:text-4xl">What’s new</h1>
        <p className="text-lg leading-8 text-muted">Recent changes to SecondServe, newest first. Dates are in IST.</p>
      </header>
      <ol className="grid gap-5">
        {WHATS_NEW_ENTRIES.map((entry) => (
          <li key={`${entry.date}-${entry.title}`} className="surface-card p-5 sm:p-7">
            <p className="mb-1 text-sm font-medium text-muted">
              <time dateTime={entry.date}>{formatIstDate(entry.date)}</time>
            </p>
            <h2 className="mb-2 text-xl font-bold tracking-tight">{entry.title}</h2>
            <p className="leading-7 text-slate-700">{entry.sentence}</p>
          </li>
        ))}
      </ol>
    </main>
  );
}
