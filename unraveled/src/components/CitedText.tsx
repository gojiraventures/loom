import React from 'react';

/**
 * Renders prose that may contain [n] or [n, m] citation markers as small superscript links to the source list
 * (#source-n), for every reader, signed in or not (Mike, 28 Dec). The source list itself is open to everyone.
 *
 * Drop-in replacement for a plain {text} render inside a <p>.
 */
export function CitedText({ text: raw }: { text: string }) {
  // The same tidy-up readers have always had (double spaces, a space before punctuation).
  const text = raw.replace(/ {2,}/g, ' ').replace(/\s+([.,;:])/g, '$1');
  const parts: React.ReactNode[] = [];
  let last = 0;
  let prevEnd = -1; // where the previous marker ended, to put a comma between neighbouring numbers
  let m: RegExpExecArray | null;
  const re = /\[(\d+(?:\s*,\s*\d+)*)\]/g; // local instance — no shared lastIndex state
  const comma = (key: string) => <sup key={key} className="citation-marker" style={{ fontSize: '0.7em' }}>,</sup>;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    m[1].split(/\s*,\s*/).forEach((n, j) => {
      if (j > 0 || prevEnd === m!.index) parts.push(comma(`${m!.index}-c${j}`));
      parts.push(
        <sup key={`${m!.index}-${n}`} className="citation-marker">
          <a
            href={`#source-${n}`}
            className="text-gold/70 hover:text-gold no-underline"
            style={{ fontSize: '0.7em', padding: '0 1px' }}
          >
            {n}
          </a>
        </sup>,
      );
    });
    last = m.index + m[0].length;
    prevEnd = last;
  }
  if (last < text.length) parts.push(text.slice(last));

  return <>{parts}</>;
}
