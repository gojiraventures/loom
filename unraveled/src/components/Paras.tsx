/**
 * Short-view text that may have paragraph breaks (Mike, 28 Dec): one <p> per paragraph. Text with no blank line
 * renders exactly as before, as a single paragraph.
 */
import { MaybeCited } from '@/components/MaybeCited';
import { CitedText } from '@/components/CitedText';

export function Paras({ text, className, cited = 'maybe' }: { text: string; className: string; cited?: 'maybe' | 'always' }) {
  const parts = text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const T = ({ t }: { t: string }) => (cited === 'always' ? <CitedText text={t} /> : <MaybeCited text={t} />);
  if (parts.length <= 1) return <p className={className}><T t={text} /></p>;
  return <>{parts.map((t, i) => <p key={i} className={i > 0 ? `${className} mt-3` : className}><T t={t} /></p>)}</>;
}
