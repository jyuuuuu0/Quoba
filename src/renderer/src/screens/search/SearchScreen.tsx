import { MessageSquareText, PanelRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Panel } from '@/components/layout/Panel'
import { Button } from '@/components/ui/Button'
import { PromptChip } from '@/components/ui/PromptChip'
import { Spinner } from '@/components/ui/Spinner'
import { useShortcut } from '@/lib/shortcuts'
import { getSource, isSourceId } from '@shared/sources'
import { classifySkip } from '@/lib/skip-reason'
import { useEngine } from '@/stores/engine'
import { useNavigation } from '@/stores/navigation'
import { useSearch } from '@/stores/search'
import { useSettings } from '@/stores/settings'
import { AnswerSection } from './AnswerSection'
import { ContextPanel } from './ContextPanel'
import { FilterBar } from './FilterBar'
import { ResultList } from './ResultList'
import { SearchBar } from './SearchBar'

function Suggestions(): React.JSX.Element {
  const { t } = useTranslation()
  const run = useSearch((state) => state.run)
  const suggestions = t('search.suggestions', { returnObjects: true }) as string[]
  return (
    <div className="mt-6 flex flex-col gap-2.5">
      <span className="text-xs text-fg-subtle">{t('search.tryAsking')}</span>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((suggestion) => (
          <PromptChip
            key={suggestion}
            icon={MessageSquareText}
            label={suggestion}
            onClick={() => void run(suggestion)}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * Explains why results may be missing: the index is still building or failed, or some sources
 * did not run. Each skipped source gets one short line with what to do; AutoRAG's own message is
 * kept behind "Details" for troubleshooting.
 */
function SearchNotes(): React.JSX.Element | null {
  const { t } = useTranslation()
  const go = useNavigation((state) => state.go)
  const status = useEngine((state) => state.status)
  const unsearched = useSearch((state) => state.unsearched)
  const notes: string[] = []
  if (status.state === 'indexing') {
    notes.push(
      status.progress
        ? t('search.notes.indexingProgress', {
            processed: status.progress.processed,
            total: status.progress.total
          })
        : t('search.notes.indexing')
    )
  } else if (status.state === 'starting') {
    notes.push(t('search.notes.starting'))
  } else if (status.state === 'error') {
    notes.push(t('search.notes.indexError', { error: status.error ?? '' }))
  }
  const skipped = unsearched.map((item) => {
    const source = isSourceId(item.source) ? getSource(item.source) : undefined
    const name = source ? t(`sourceNames.${source.id}`) : item.source
    const kind = classifySkip(item.reason)
    return { ...item, name, kind, tool: source?.cli ?? name }
  })
  if (notes.length === 0 && skipped.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5 text-xs text-fg-subtle">
      {notes.map((note) => (
        <p key={note} className="m-0">
          {note}
        </p>
      ))}
      {skipped.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {skipped.map((item) => (
            <li key={item.source} className="flex flex-wrap items-center gap-x-2">
              <span>{t(`search.skip.${item.kind}`, { source: item.name, tool: item.tool })}</span>
              {(item.kind === 'missing-tool' || item.kind === 'needs-setup') && (
                <button
                  type="button"
                  onClick={() => go('sources')}
                  className="text-fg-muted underline-offset-2 hover:text-fg hover:underline"
                >
                  {t('search.skip.install')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {skipped.length > 0 && (
        <details className="mt-0.5">
          <summary className="cursor-default text-fg-faint hover:text-fg-subtle">
            {t('search.skip.details')}
          </summary>
          <ul
            data-selectable
            className="m-0 mt-1 flex list-none flex-col gap-1 p-0 break-words text-fg-faint"
          >
            {skipped.map((item) => (
              <li key={item.source}>
                {item.name}: {item.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function Body(): React.JSX.Element {
  const { t } = useTranslation()
  const { hits, loading, error, query, partial } = useSearch()
  const hasSources = useSettings((state) =>
    Object.values(state.settings?.sources ?? {}).some((source) => source?.enabled)
  )
  const go = useNavigation((state) => state.go)

  if (!hasSources) {
    return (
      <div className="mt-6 flex flex-col items-start gap-3">
        <p className="m-0 text-fg-muted">{t('search.noSources')}</p>
        <Button variant="primary" size="sm" onClick={() => go('sources')}>
          {t('sources.add')}
        </Button>
      </div>
    )
  }
  if (loading) return <Spinner label={t('common.loading')} className="mt-6" />
  if (error)
    return (
      <div className="mt-6 flex flex-col gap-1.5">
        <p className="m-0 text-fg-muted">{t('search.failed')}</p>
        <p data-selectable className="m-0 text-xs break-words text-fg-subtle">
          {error}
        </p>
      </div>
    )
  if (!query) return <Suggestions />
  if (hits.length === 0)
    return (
      <div className="mt-6 flex flex-col gap-2">
        <p className="m-0 text-fg-muted">{t('search.noResults')}</p>
        <SearchNotes />
      </div>
    )
  return (
    <div className="mt-2 flex flex-col border-t border-line pt-1">
      {partial && (
        <div className="py-2">
          <SearchNotes />
        </div>
      )}
      <ResultList />
    </div>
  )
}

export function SearchScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const query = useSearch((state) => state.query)
  const hits = useSearch((state) => state.hits)
  const loading = useSearch((state) => state.loading)
  const contextOpen = useNavigation((state) => state.contextOpen)
  const toggleContext = useNavigation((state) => state.toggleContext)
  const shortcut = useSettings((state) => state.settings?.shortcuts.toggleContext)
  useShortcut(shortcut, toggleContext)

  return (
    <Panel
      title={t('nav.search')}
      trail={query || undefined}
      actions={
        <button
          type="button"
          onClick={() => toggleContext()}
          aria-label={t('context.toggle')}
          aria-pressed={contextOpen}
          className="flex size-7 items-center justify-center rounded-control text-fg-subtle hover:bg-hover hover:text-fg"
        >
          <PanelRight aria-hidden="true" size={15} />
        </button>
      }
    >
      <main className="scroll-thin flex min-w-0 flex-1 flex-col gap-3.5 overflow-y-auto px-7 py-6">
        <SearchBar />
        <FilterBar count={query && !loading ? hits.length : undefined} />
        <AnswerSection />
        <Body />
      </main>
      {contextOpen && <ContextPanel />}
    </Panel>
  )
}
