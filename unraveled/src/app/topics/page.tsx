export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { getPublishedTopics } from '@/lib/topics';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.unraveledtruth.com';

const TITLE = 'Research — Unraveled Truth';
const DESCRIPTION = 'Cross-tradition evidence dossiers — every published investigation, ranked by convergence score.';

export const metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: `${BASE_URL}/topics` },
  openGraph: {
    type: 'website',
    title: TITLE,
    description: DESCRIPTION,
    url: `${BASE_URL}/topics`,
    siteName: 'Unraveled',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
  },
};

export default async function TopicsPage() {
  const topics = await getPublishedTopics();

  return (
    <div className="min-h-screen bg-ground text-text-primary flex flex-col">
      <Header />
      <div className="max-w-5xl mx-auto px-6 py-12 flex-1">

        <div className="mb-12">
          <p className="font-mono text-[10px] uppercase tracking-widest text-gold mb-3">Research Index</p>
          <h1 className="font-serif text-4xl mb-4">All Research</h1>
          <p className="text-text-secondary max-w-2xl">
            Every published dossier, cross-referencing independent traditions for structural convergence.
          </p>
        </div>

        {topics.length === 0 ? (
          <p className="text-text-tertiary font-mono text-sm">No research published yet.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {topics.map((t) => (
              <Link
                key={t.slug}
                href={`/topics/${t.slug}`}
                className="group block border border-border bg-ground-light hover:border-gold/30 transition-colors rounded p-5"
              >
                <h2 className="font-serif text-base group-hover:text-gold transition-colors leading-tight mb-2">
                  {t.title}
                </h2>
                {t.summary && (
                  <p className="text-xs text-text-secondary leading-relaxed line-clamp-3 mb-3">
                    {t.summary}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
                  {t.convergence_score > 0 && (
                    <span className="font-mono text-[9px] text-gold border border-gold/30 px-1.5 py-0.5">
                      {Math.round(t.convergence_score)}% convergence
                    </span>
                  )}
                  {t.key_traditions.slice(0, 2).map((tr) => (
                    <span key={tr} className="font-mono text-[9px] uppercase tracking-widest text-text-tertiary">
                      {tr}
                    </span>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <Footer />
    </div>
  );
}
