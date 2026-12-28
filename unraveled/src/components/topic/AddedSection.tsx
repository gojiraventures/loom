/**
 * A section added by an approved reader plan (Mike, 28 Dec): a title and plain text with [n] citations.
 * The text is never treated as markup: paragraphs, "- " lists and a small "|" table are built as React
 * elements, so anything that looks like HTML shows as plain characters.
 */
import { CitedText } from '@/components/CitedText';
import { hasCitationMarkers } from '@/lib/citation-markers';
import type { AddedSection as Section } from '@/lib/gate/types';

export type Block =
  | { type: 'p'; text: string }
  | { type: 'list'; lead: string; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] };

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isRule = (line: string) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line.trim());

/** Splits section text into paragraphs, lists and tables (a table is a block of lines starting with "|"). */
export function parseBlocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2 && lines.every((l) => l.startsWith('|')) && isRule(lines[1])) {
      out.push({ type: 'table', head: cells(lines[0]), rows: lines.slice(2).map(cells) });
      continue;
    }
    const items = lines.filter((l) => /^[-•–]\s+/.test(l));
    if (items.length >= 2) {
      out.push({ type: 'list', lead: lines.filter((l) => !/^[-•–]\s+/.test(l)).join(' '), items: items.map((l) => l.replace(/^[-•–]\s+/, '')) });
      continue;
    }
    out.push({ type: 'p', text: lines.join(' ') });
  }
  return out;
}

const Text = ({ text }: { text: string }) => (hasCitationMarkers(text) ? <CitedText text={text} /> : <>{text}</>);

export const sectionAnchor = (id: string) => `added-${id.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'section'}`;

export function AddedSection({ section }: { section: Section }) {
  return (
    <section className="border-b border-border" id={sectionAnchor(section.id)}>
      <div className="max-w-[var(--spacing-content)] mx-auto px-6 py-8">
        <h2 className="font-serif text-2xl text-text-primary mb-5">{section.title}</h2>
        <AddedSectionBody text={section.text} />
      </div>
    </section>
  );
}

/** The text of an added section without its own heading (used inside the cultures block). */
export function AddedSectionBody({ text, className = 'max-w-2xl space-y-4' }: { text: string; className?: string }) {
  return (
        <div className={className}>
          {parseBlocks(text).map((b, i) => {
            if (b.type === 'table') {
              return (
                <div key={i} className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr>{b.head.map((h, j) => <th key={j} className="font-mono text-[10px] tracking-[0.12em] uppercase text-text-tertiary border-b border-border py-2 pr-4 align-bottom">{h}</th>)}</tr>
                    </thead>
                    <tbody>
                      {b.rows.map((row, j) => (
                        <tr key={j} className="border-b border-border/40 last:border-b-0">
                          {row.map((c, k) => <td key={k} className="text-text-secondary leading-relaxed py-2 pr-4 align-top"><Text text={c} /></td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }
            if (b.type === 'list') {
              return (
                <div key={i}>
                  {b.lead && <p className="text-base text-text-secondary leading-[1.85]"><Text text={b.lead} /></p>}
                  <ul className={`list-disc pl-5 space-y-1 ${b.lead ? 'mt-2' : ''}`}>
                    {b.items.map((it, j) => <li key={j} className="text-base text-text-secondary leading-[1.85]"><Text text={it} /></li>)}
                  </ul>
                </div>
              );
            }
            return <p key={i} className="text-base text-text-secondary leading-[1.85]"><Text text={b.text} /></p>;
          })}
        </div>
  );
}
