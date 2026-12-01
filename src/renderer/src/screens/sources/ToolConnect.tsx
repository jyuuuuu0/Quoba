import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useSources } from '@/stores/sources'

/**
 * One button for Discord: Quoba downloads discrawl (verified release), imports what the Discord
 * app has cached on this computer, and indexes it. No bot token and no terminal needed.
 */
export function DiscordConnect({ installed }: { installed: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const probe = useSources((state) => state.probe)
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle')
  const [detail, setDetail] = useState<string>()

  const connect = async (): Promise<void> => {
    setState('working')
    setDetail(undefined)
    try {
      await api.invoke('tools:connect', { source: 'discord' })
      setState('done')
      void probe()
    } catch (error) {
      setState('failed')
      setDetail(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className="flex flex-col gap-2 text-sm text-fg-muted">
      <p className="m-0">{t('sources.discord.body')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="primary" disabled={state === 'working'} onClick={() => void connect()}>
          <Download aria-hidden="true" size={14} />
          {state === 'working'
            ? t('sources.discord.working')
            : installed
              ? t('sources.discord.reimport')
              : t('sources.discord.connect')}
        </Button>
        {state === 'done' && (
          <span role="status" className="text-xs text-fg-subtle">
            {t('sources.discord.done')}
          </span>
        )}
      </div>
      {state === 'failed' && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="m-0 text-xs text-amber-300/90">{t('sources.discord.failed')}</p>
          {detail && (
            <p data-selectable className="m-0 text-xs break-words text-fg-faint">
              {detail}
            </p>
          )}
        </div>
      )}
      <p className="m-0 text-xs text-fg-subtle">{t('sources.discord.note')}</p>
    </div>
  )
}
