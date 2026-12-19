import Link from 'next/link';

const STEPS = [
  ['1', 'Scan shop QR', 'Open the shop page directly on your phone — no app or sign-up.'],
  ['2', 'Upload & customize', 'Choose pages, colour, double-sided, copies, and binding with instant pricing.'],
  ['3', 'Track & collect', 'Watch live print status and pick up your order at the counter.'],
];

export default function Home() {
  return (
    <main className="max-w-md mx-auto min-h-screen flex flex-col justify-between p-5 pt-12 pb-8">
      <div className="space-y-8">
        <header className="space-y-2.5">
          <div className="flex items-center gap-3">
            <img src="/logo.svg" alt="PrintFlow logo" className="w-11 h-11 rounded-2xl shadow-sm shrink-0" />
            <div>
              <span className="pill bg-blue-50 text-brand">Self-service printing</span>
              <h1 className="text-3xl font-bold tracking-tight text-ink leading-tight mt-0.5">PrintFlow</h1>
            </div>
          </div>
          <p className="text-mute text-base">Scan. Upload. Pay. Print.</p>
        </header>

        <ol className="space-y-3">
          {STEPS.map(([n, title, desc]) => (
            <li key={n} className="card flex items-start gap-3.5">
              <span className="w-7 h-7 rounded-full bg-blue-50 text-brand text-xs font-bold grid place-items-center shrink-0 mt-0.5">{n}</span>
              <div className="min-w-0">
                <p className="font-semibold text-sm">{title}</p>
                <p className="text-xs text-mute leading-relaxed mt-0.5">{desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-2.5 pt-8">
        <Link className="btn flex items-center justify-center w-full" href="/s/campus-print-point">Open customer page (demo shop)</Link>
        <Link className="btn2 flex items-center justify-center w-full" href="/dashboard">Shopkeeper dashboard</Link>
        <Link className="block text-center text-sm font-semibold text-brand py-2 hover:underline" href="/register">Register your own print shop →</Link>
      </div>
    </main>
  );
}
