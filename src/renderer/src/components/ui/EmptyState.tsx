import type { LucideIcon } from 'lucide-react'

export interface EmptyStateProps {
  icon: LucideIcon
  title: string
  body: string
  /** Buttons or chips under the text. */
  children?: React.ReactNode
  /** A faded sample of what the screen will show once there is data. */
  preview?: React.ReactNode
}

/**
 * What a screen says before it has anything to show: what will appear here, where it comes
 * from, and the next step. A blank panel with one grey line reads as broken.
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  children,
  preview
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-6 rounded-card border border-dashed border-line px-6 py-7">
      <div className="flex gap-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted">
          <Icon aria-hidden="true" size={17} />
        </span>
        <div className="flex flex-col gap-1.5">
          <h2 className="m-0 text-base font-medium">{title}</h2>
          <p className="m-0 max-w-[480px] text-fg-muted">{body}</p>
          {children && <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>}
        </div>
      </div>
      {preview && (
        <div aria-hidden="true" className="pointer-events-none opacity-45 select-none">
          {preview}
        </div>
      )}
    </div>
  )
}
