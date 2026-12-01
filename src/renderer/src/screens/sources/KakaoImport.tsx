import { FileUp, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChatImport } from '@shared/settings'
import { Button } from '@/components/ui/Button'
import { formatDay, formatNumber } from '@/i18n/format'
import { api } from '@/lib/api'
import { useSettings } from '@/stores/settings'

const NO_IMPORTS: ChatImport[] = []

/**
 * Imports KakaoTalk "Export chat" files. This is how KakaoTalk works on Windows, where AutoRAG's
 * live connection (lazykatok, macOS only) is not available; on macOS it is an alternative.
 */
export function KakaoImport(): React.JSX.Element {
  const { t } = useTranslation()
  const imports = useSettings((state) => state.settings?.sources.kakaotalk?.imports ?? NO_IMPORTS)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()

  const importFiles = async (): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    try {
      const result = await api.invoke('imports:kakaotalk')
      if (result.canceled) return
      const parts: string[] = []
      if (result.imported.length > 0)
        parts.push(t('sources.kakao.imported', { count: result.imported.length }))
      if (result.failed.length > 0) parts.push(t('sources.kakao.failed', { files: result.failed.join(', ') }))
      setMessage(parts.join(' '))
    } catch {
      setMessage(t('sources.kakao.importError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <ol className="m-0 flex flex-col gap-1 pl-4 text-fg-muted">
        <li>{t('sources.kakao.stepPc')}</li>
        <li>{t('sources.kakao.stepMobile')}</li>
        <li>{t('sources.kakao.stepImport')}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => void importFiles()}>
          <FileUp aria-hidden="true" size={14} />
          {busy ? t('sources.kakao.importing') : t('sources.kakao.import')}
        </Button>
        {message && (
          <span role="status" className="text-xs text-fg-subtle">
            {message}
          </span>
        )}
      </div>
      {imports.length > 0 && (
        <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-control border border-line p-0">
          {imports.map((chat) => (
            <li key={chat.folder} className="flex items-center gap-3 px-3 py-2">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{chat.room}</span>
                <span className="text-xs text-fg-subtle">
                  {t('sources.kakao.summary', {
                    count: chat.messages,
                    messages: formatNumber(chat.messages),
                    from: formatDay(chat.from),
                    to: formatDay(chat.to)
                  })}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('sources.kakao.remove', { room: chat.room })}
                onClick={() =>
                  void api.invoke('imports:remove', { source: 'kakaotalk', folder: chat.folder })
                }
              >
                <Trash2 aria-hidden="true" size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="m-0 text-xs text-fg-subtle">{t('sources.kakao.note')}</p>
    </div>
  )
}
