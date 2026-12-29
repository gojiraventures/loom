/**
 * The source fetcher's own notes after an unreadable page (source-text.ts). The release gate strips exactly
 * these before sorting unreadable sources into sign-offs (release.ts), so both read them from here.
 */
export const ARCHIVE_NOT_READABLE = '; the archived copy was not readable either';
export const NO_ARCHIVE = '; no archived copy exists';
/** The most text the fetcher keeps from one source (R86 1, R87 6). A longer source is marked `cut`. */
export const MAX_CHARS = 3_000_000;
