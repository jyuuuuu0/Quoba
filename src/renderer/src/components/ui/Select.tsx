import clsx from 'clsx'
import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

export interface SelectOption {
  value: string
  label: string
  /** Smaller second line, e.g. the language "System" currently resolves to. */
  hint?: string
}

export interface SelectProps {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  id?: string
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

/**
 * A listbox styled like the rest of the app. The native <select> popup follows the OS look,
 * which clashes with the dark theme, so this draws its own menu with full keyboard support.
 */
export function Select({
  options,
  value,
  onChange,
  id,
  disabled,
  className,
  'aria-label': ariaLabel
}: SelectProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const listId = useId()
  const current = options.find((option) => option.value === value)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent): void => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const show = (): void => {
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option.value === value)
      )
    )
    setOpen(true)
  }

  const pick = (index: number): void => {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disabled) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        show()
      }
      return
    }
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      setOpen(false)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(options.length - 1, index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(active)
    }
  }

  return (
    <div ref={root} className={clsx('no-drag relative inline-flex min-w-[168px]', className)}>
      <button
        id={id}
        type="button"
        // Focus stays on this button while arrows move through the list, so it is the combobox
        // and points screen readers at the active option.
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={clsx(
          'flex h-[30px] w-full items-center gap-2 rounded-control border bg-field pr-2 pl-2.5 text-left text-base text-fg outline-none',
          'transition-colors disabled:opacity-50',
          open ? 'border-fg-faint' : 'border-line-strong hover:border-fg-faint focus-visible:border-fg-faint'
        )}
      >
        <span className="flex-1 truncate">{current?.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={clsx('size-3.5 shrink-0 text-fg-subtle transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-[calc(100%+4px)] right-0 left-0 z-50 m-0 flex list-none flex-col rounded-control border border-line-strong bg-raised p-1"
        >
          {options.map((option, index) => {
            const selected = option.value === value
            return (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(index)}
                className={clsx(
                  'flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-sm',
                  index === active ? 'bg-hover text-fg' : 'text-fg-muted'
                )}
              >
                <span className="flex flex-1 flex-col">
                  <span className={clsx(selected && 'text-fg')}>{option.label}</span>
                  {option.hint && <span className="text-xs text-fg-subtle">{option.hint}</span>}
                </span>
                {selected && <Check aria-hidden="true" size={13} className="shrink-0 text-mint" />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
