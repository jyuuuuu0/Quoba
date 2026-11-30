import { ArrowUpRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

/** A suggestion that runs when clicked: shaped like a button so it reads as one, not as plain text. */
export function PromptChip({
  icon: Icon,
  label,
  onClick
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex h-8 items-center gap-2 rounded-full border border-line bg-raised/40 pr-2.5 pl-3 text-sm text-fg-muted transition-colors hover:border-fg-faint hover:bg-hover hover:text-fg"
    >
      <Icon aria-hidden="true" size={13} className="text-fg-subtle group-hover:text-mint" />
      <span>{label}</span>
      <ArrowUpRight
        aria-hidden="true"
        size={13}
        className="text-fg-faint transition-transform group-hover:translate-x-px group-hover:-translate-y-px group-hover:text-fg-muted"
      />
    </button>
  )
}
