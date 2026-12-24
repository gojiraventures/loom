import { Prose } from '@/components/topic/Prose';

interface OverviewSummaryProps {
  summary: string;
}

export function OverviewSummary({ summary }: OverviewSummaryProps) {

  return (
    <section className="border-b border-border">
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-8">
        <span className="font-mono text-[9px] tracking-[0.25em] uppercase text-gold block mb-5">
          What This Is About
        </span>
        <div className="max-w-2xl">
          {/* Cap at 3 blocks so fallback content doesn't overflow. */}
          <Prose text={summary} max={3} className="text-base text-text-secondary leading-[1.85]" />
        </div>
      </div>
    </section>
  );
}
