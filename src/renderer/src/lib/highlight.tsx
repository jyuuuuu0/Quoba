import { highlightPattern } from './highlight-pattern'

/** Wraps query terms in the text with a subtle mint mark (see `highlightPattern` for the rules). */
export function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  const pattern = highlightPattern(query)
  if (!pattern) return <>{text}</>
  const parts = text.split(pattern)
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          // No horizontal padding: a mark inside a word must not split it visually.
          <mark key={index} className="rounded-[3px] bg-mint-soft text-inherit">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  )
}
