/**
 * Paragraphs of report text. A block whose lines start with "- " or "• " is a
 * real list, not one run-on paragraph (24 Dec: briefs ran lists together).
 */
import { CitedText } from '@/components/CitedText';

export function Prose({ text, className = 'text-text-secondary leading-relaxed', max }: { text: string; className?: string; max?: number }) {
  const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).slice(0, max);
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const items = lines.filter((l) => /^[-•–]\s+/.test(l));
        const lead = lines.filter((l) => !/^[-•–]\s+/.test(l));
        if (items.length >= 2) {
          return (
            <div key={i} className={i > 0 ? 'mt-4' : ''}>
              {lead.length > 0 && <p className={className}><CitedText text={lead.join(' ')} /></p>}
              <ul className={`list-disc pl-5 space-y-1 ${lead.length ? 'mt-2' : ''}`}>
                {items.map((l, j) => <li key={j} className={className}><CitedText text={l.replace(/^[-•–]\s+/, '')} /></li>)}
              </ul>
            </div>
          );
        }
        return <p key={i} className={`${className} ${i > 0 ? 'mt-4' : ''}`}><CitedText text={block.replace(/\n/g, ' ')} /></p>;
      })}
    </>
  );
}
