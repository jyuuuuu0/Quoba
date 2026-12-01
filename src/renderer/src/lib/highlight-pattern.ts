/** Latin letters and digits only: such terms are words, so they must match whole words. */
const LATIN_TERM = /^[A-Za-z0-9_-]+$/

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Builds the pattern that marks query terms in a result, or `undefined` when nothing is worth
 * marking (terms shorter than two characters).
 *
 * - English and numbers match whole words only: "PR" marks "PR" but not "Project" or "preview".
 * - Korean and Japanese match inside words, because particles attach to them: "회의" marks
 *   "회의가" and "회의는".
 */
export function highlightPattern(query: string): RegExp | undefined {
  const parts = query
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2)
    .map((word) =>
      LATIN_TERM.test(word) ? `(?<![\\p{L}\\p{N}_])${escape(word)}(?![\\p{L}\\p{N}_])` : escape(word)
    )
  return parts.length > 0 ? new RegExp(`(${parts.join('|')})`, 'giu') : undefined
}
