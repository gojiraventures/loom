import Link from 'next/link';

interface SignupCTAProps {
  topicTitle: string;
  slug: string;
  findingsCount?: number;
  traditionsCount?: number;
  /** The page shows a timeline: only then is one promised (R65). */
  hasTimeline?: boolean;
}

export function SignupCTA({ topicTitle, slug, findingsCount, traditionsCount, hasTimeline = false }: SignupCTAProps) {
  const bullets: string[] = [];
  if (findingsCount && findingsCount > 0) bullets.push(`${findingsCount} finding${findingsCount === 1 ? '' : 's'}`);
  if (traditionsCount && traditionsCount > 0) bullets.push(`${traditionsCount} cultural perspective${traditionsCount === 1 ? '' : 's'}`);
  bullets.push('full debate', ...(hasTimeline ? ['timeline'] : []), 'every source');

  return (
    <section className="border-b border-border">
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-10">
        {/* Inverted card — warm parchment on dark background, the one break from the dark scheme */}
        <div
          className="p-6 sm:p-8"
          style={{ background: '#EDE8DF' }}
        >
          <span
            className="font-mono text-[9px] tracking-[0.25em] uppercase block mb-3"
            style={{ color: '#9A6235' }}
          >
            Go Deeper
          </span>
          <h2
            className="font-serif text-xl sm:text-2xl mb-3"
            style={{ color: '#1A1712' }}
          >
            The full picture on {topicTitle}.
          </h2>
          <p
            className="text-sm leading-[1.8] mb-6 max-w-xl"
            style={{ color: '#4A3F35' }}
          >
            {bullets.join(', ')}. No ads, no sponsors.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            {/* One button: the full research (24 Dec: no account pitch). */}
            <Link
              href={`/topics/${slug}?view=deep`}
              className="font-mono text-[10px] tracking-[0.15em] uppercase px-5 py-3 text-center transition-opacity hover:opacity-90"
              style={{ background: '#9A6235', color: '#FFF8F0' }}
            >
              Read the full research
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
