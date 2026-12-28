import { citeText, type SafetyNote as Note } from '@/lib/research/safety-notes';

/** Always-visible health line, with the full note opening in place. A native <details> element:
 *  no script and no pop-up, works by keyboard and screen reader, and the full text is in the page. */
export function SafetyNote({ note }: { note: Note }) {
  return (
    <section className="border-b border-border bg-gold/5" aria-label="Health note">
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-4 flex flex-col sm:flex-row items-start gap-2 sm:gap-3">
        <span className="font-mono text-[9px] tracking-[0.18em] uppercase text-gold shrink-0 pt-0.5">Health note</span>
        <div className="max-w-3xl">
          {note.short ? (
            <div className="text-sm text-text-secondary leading-relaxed space-y-1">
              <p>{note.short.first}</p>
              <ul className="list-disc pl-5 space-y-0.5">
                {note.short.lines.map((l) => (
                  <li key={l.name}><strong className="text-text-primary">{l.name}:</strong> {l.text}</li>
                ))}
              </ul>
              <p>{note.short.last}</p>
            </div>
          ) : (
            <p className="text-sm text-text-secondary leading-relaxed">{note.summary}</p>
          )}
          <details className="mt-2 group">
            <summary className="cursor-pointer text-sm text-gold underline underline-offset-2 py-1">
              Read the full safety note
            </summary>
            <div className="mt-3 space-y-3 text-sm text-text-secondary leading-relaxed">
              {note.sections.map((s) => (
                <p key={s.lead}>
                  <strong className="text-text-primary">{s.lead}</strong> {s.text}
                </p>
              ))}
              <div>
                <p className="font-mono text-[9px] tracking-[0.18em] uppercase text-text-tertiary mb-1">Sources</p>
                <ol className="list-decimal pl-5 space-y-1 text-xs">
                  {note.sources.map((s) => (
                    <li key={s.url} className="break-words">
                      {citeText(s.cite)} <a href={s.url} className="underline">{s.url}</a>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}
