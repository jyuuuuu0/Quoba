import clsx from 'clsx'
import { CalendarRange, Hash, Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SearchHit } from '@shared/engine'
import { Panel } from '@/components/layout/Panel'
import { EmptyState } from '@/components/ui/EmptyState'
import { PromptChip } from '@/components/ui/PromptChip'
import { SourceIcon } from '@/components/ui/SourceIcon'
import { Spinner } from '@/components/ui/Spinner'
import { formatDay, formatTime } from '@/i18n/format'
import { api } from '@/lib/api'
import { Highlight } from '@/lib/highlight'

function dayKey(time: string): string {
  const date = new Date(time)
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

/** A faded, made-up timeline so the first visit shows the shape of the result. */
function TimelinePreview(): React.JSX.Element {
  const { t } = useTranslation()
  const rows = t('timeline.preview', { returnObjects: true }) as {
    day: string
    who: string
    text: string
    me?: boolean
  }[]
  return (
    <ol className="m-0 flex list-none flex-col border-l border-line p-0">
      {rows.map((row) => (
        <li key={row.text} className="relative flex gap-3 py-1.5 pl-5">
          <span
            className={clsx(
              'absolute top-3 -left-[4px] size-[7px] rounded-full',
              row.me ? 'bg-mint' : 'bg-fg-faint'
            )}
          />
          <span className="w-14 shrink-0 text-xs text-fg-subtle">{row.day}</span>
          <span className="flex min-w-0 flex-col">
            <span className="text-sm text-fg-subtle">{row.who}</span>
            <span className="truncate">{row.text}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Everything said about one topic, oldest first, grouped by day: who said what, and when it changed. */
export function TimelineScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  // Only the latest search may write results; an older, slower response is dropped.
  const latest = useRef(0)

  const run = async (next?: string): Promise<void> => {
    const text = (next ?? query).trim()
    if (!text) return
    const request = ++latest.current
    setLoading(true)
    setFailed(false)
    setQuery(text)
    setTopic(text)
    try {
      const response = await api.invoke('search:run', { query: text, limit: 120 })
      if (request !== latest.current) return
      setHits(response.hits.filter((hit) => hit.time).sort((a, b) => a.time!.localeCompare(b.time!)))
    } catch {
      if (request !== latest.current) return
      setFailed(true)
      setHits([])
    } finally {
      if (request === latest.current) setLoading(false)
    }
  }

  const days: { key: string; hits: SearchHit[] }[] = []
  for (const hit of hits) {
    const key = dayKey(hit.time!)
    const last = days.at(-1)
    if (last?.key === key) last.hits.push(hit)
    else days.push({ key, hits: [hit] })
  }

  return (
    <Panel title={t('nav.timeline')} trail={topic || undefined}>
      <main className="scroll-thin flex-1 overflow-y-auto px-10 py-8">
        <div className="mx-auto flex max-w-[720px] flex-col gap-6">
          <p className="m-0 text-fg-muted">{t('timeline.intro')}</p>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault()
              void run()
            }}
            className="flex h-[38px] items-center gap-2.5 rounded-lg border border-line-strong bg-field px-3 focus-within:border-fg-faint"
          >
            <Search aria-hidden="true" size={14} className="text-fg-subtle" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('timeline.placeholder')}
              aria-label={t('timeline.label')}
              className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-fg-subtle"
            />
          </form>
          {loading && <Spinner label={t('common.loading')} />}
          {failed && <p className="m-0 text-fg-muted">{t('search.failed')}</p>}
          {!loading && !topic && (
            <EmptyState
              icon={CalendarRange}
              title={t('timeline.idleTitle')}
              body={t('timeline.idleBody')}
              preview={<TimelinePreview />}
            >
              {(t('timeline.topics', { returnObjects: true }) as string[]).map((example) => (
                <PromptChip key={example} icon={Hash} label={example} onClick={() => void run(example)} />
              ))}
            </EmptyState>
          )}
          {!loading && topic && hits.length === 0 && !failed && (
            <EmptyState
              icon={CalendarRange}
              title={t('timeline.emptyTitle')}
              body={t('timeline.emptyBody')}
            />
          )}
          <ol className="m-0 flex list-none flex-col gap-6 p-0">
            {days.map((day) => (
              <li key={day.key} className="flex flex-col gap-2">
                <h2 className="m-0 text-sm font-medium text-fg-subtle">{formatDay(day.hits[0]!.time!)}</h2>
                <ol className="m-0 flex list-none flex-col border-l border-line p-0">
                  {day.hits.map((hit) => (
                    <li key={hit.id} className="relative flex gap-3 py-2 pl-5">
                      <span
                        aria-hidden="true"
                        className={clsx(
                          'absolute top-3.5 -left-[4px] size-[7px] rounded-full',
                          hit.isMe ? 'bg-mint' : 'bg-fg-faint'
                        )}
                      />
                      <span className="w-11 shrink-0 pt-px text-xs text-fg-subtle">
                        {formatTime(hit.time!)}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 text-sm text-fg-subtle">
                          <SourceIcon source={hit.sourceId} size={12} />
                          <span className={hit.isMe ? 'text-fg' : 'text-fg-muted'}>
                            {hit.isMe ? t('common.me') : (hit.author ?? t(`sourceNames.${hit.sourceId}`))}
                          </span>
                          {hit.place && <span className="truncate">· {hit.place}</span>}
                        </span>
                        <p data-selectable className="m-0 line-clamp-4">
                          <Highlight text={hit.text} query={topic} />
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        </div>
      </main>
    </Panel>
  )
}
