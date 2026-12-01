import { Check, Download, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { autoSourcesFor, type AutoConnectResult } from '@shared/auto-connect'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useSources } from '@/stores/sources'

/**
 * "Connect everything" at the top of Sources: installs and imports every source this computer
 * can connect by itself, one after another, and says which ones still need the user.
 */
export function AutoConnectAll(): React.JSX.Element | null {
  const { t } = useTranslation()
  const probe = useSources((state) => state.probe)
  const [working, setWorking] = useState(false)
  const [results, setResults] = useState<AutoConnectResult[]>()
  const [error, setError] = useState<string>()
  const sources = autoSourcesFor(window.quoba.platform)
  if (sources.length === 0) return null
  const apps = sources.map((id) => t(`sourceNames.${id}`)).join(', ')

  const connectAll = async (): Promise<void> => {
    setWorking(true)
    setError(undefined)
    setResults(undefined)
    try {
      setResults(await api.invoke('tools:connectAll'))
      void probe()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-control border border-line p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-sm font-medium text-fg">{t('sources.auto.title')}</h2>
        <p className="m-0 text-sm text-fg-muted">{t('sources.auto.intro', { apps })}</p>
      </div>
      <Button
        size="sm"
        variant="primary"
        className="self-start"
        disabled={working}
        onClick={() => void connectAll()}
      >
        <Download aria-hidden="true" size={14} />
        {working ? t('sources.auto.workingAll') : t('sources.auto.connectAll')}
      </Button>
      {results && (
        <ul role="status" className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
          {results.map((result) => (
            <li key={result.source} className="flex items-start gap-2">
              {result.ok ? (
                <Check aria-hidden="true" size={14} className="mt-0.5 shrink-0 text-emerald-400" />
              ) : (
                <X aria-hidden="true" size={14} className="mt-0.5 shrink-0 text-fg-subtle" />
              )}
              <span className="flex min-w-0 flex-col">
                <span className="text-fg">
                  {t(`sourceNames.${result.source}`)} ·{' '}
                  {result.ok
                    ? t('sources.auto.connected')
                    : t('sources.auto.skipped', { app: t(`sourceNames.${result.source}`) })}
                </span>
                {result.error && (
                  <span data-selectable className="text-xs break-words text-fg-faint">
                    {result.error}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-amber-300/90">
          {error}
        </p>
      )}
      <p className="m-0 text-xs text-fg-subtle">{t('sources.auto.manual')}</p>
    </section>
  )
}
