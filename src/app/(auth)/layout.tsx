import { Wordmark } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside data-surface="dark" className="bg-burgundy text-ivory px-6 py-6 lg:px-14 lg:py-14 flex flex-col justify-between">
        <Wordmark />
        <div className="hidden lg:block max-w-md">
          <span aria-hidden className="block h-px w-14 bg-champagne mb-8" />
          <p className="font-display text-5xl leading-[1.05]">Residences, curated with care.</p>
          <p className="mt-6 text-ivory/75 leading-relaxed">
            One account for buyers, channel partners and the team behind every listing. Sign in to continue where you left off.
          </p>
        </div>
        <p className="hidden lg:block text-xs tracking-wide text-ivory/60">Staff and partner access is protected by multi-factor authentication.</p>
      </aside>
      <main id="main" className="bg-bg flex items-center justify-center px-6 py-10 lg:px-14">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
