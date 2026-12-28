/**
 * Text that may carry [n] citation markers (Mike, 28 Dec): with markers it renders through CitedText
 * (small links to the source list, by the existing subscriber rule); without them it is the same
 * plain text as before, untouched.
 */
import { CitedText } from '@/components/CitedText';
import { hasCitationMarkers } from '@/lib/citation-markers';

export function MaybeCited({ text }: { text: string | null | undefined }) {
  if (!text) return <>{text}</>;
  return hasCitationMarkers(text) ? <CitedText text={text} /> : <>{text}</>;
}
