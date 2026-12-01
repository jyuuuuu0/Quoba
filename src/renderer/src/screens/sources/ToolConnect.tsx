import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AutoSourceId } from '@shared/auto-connect'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useSources } from '@/stores/sources'

/**
 * One button per auto-connect source: Quoba downloads its CLI (verified release), imports what the
 * desktop app has stored on this computer, and indexes it. No token and no terminal needed.
 */
export function ToolConnect({
  source,
  installed
}: {
  source: AutoSourceId
  installed: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const probe = useSources((state) => state.probe)
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle')
  const [detail, setDetail] = useState<string>()
  const app = t(`sourceNames.${source}`)

  const connect = async (): Promise<void> => {
    setState('working')
    setDetail(undefined)
    try {
      await api.invoke('tools:connect', { source })
      setState('done')
      void probe()
    } catch (error) {
      setState('failed')
      setDetail(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className="flex flex-col gap-2 text-sm text-fg-muted">
      <p className="m-0">{t('sources.auto.body', { app, tool: t(`sources.auto.tools.${source}`) })}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="primary" disabled={state === 'working'} onClick={() => void connect()}>
          <Download aria-hidden="true" size={14} />
          {state === 'working'
            ? t('sources.auto.working')
            : installed
              ? t('sources.auto.reimport')
              : t('sources.auto.connect')}
        </Button>
        {state === 'done' && (
          <span role="status" className="text-xs text-fg-subtle">
            {t('sources.auto.done')}
          </span>
        )}
      </div>
      {state === 'failed' && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="m-0 text-xs text-amber-300/90">{t('sources.auto.failed', { app })}</p>
          {detail && (
            <p data-selectable className="m-0 text-xs break-words text-fg-faint">
              {detail}
            </p>
          )}
        </div>
      )}
      <p className="m-0 text-xs text-fg-subtle">{t('sources.auto.note', { app })}</p>
    </div>
  )
}
