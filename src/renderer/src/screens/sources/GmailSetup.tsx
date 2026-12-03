import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useSettings } from '@/stores/settings'
import { useSources } from '@/stores/sources'

const inputClass =
  'h-[30px] w-full rounded-control border border-line-strong bg-field px-2.5 text-base text-fg outline-none placeholder:text-fg-subtle focus:border-fg-faint'

const APP_PASSWORDS_URL = 'https://myaccount.google.com/apppasswords'

type Outcome =
  | { state: 'idle' | 'working' }
  | { state: 'done'; messages: number; syncError?: string; mailOff?: boolean }
  | { state: 'failed'; error: 'login' | 'node' | 'other'; detail?: string }

/** Turns the main process's error (`gmail-login-failed: <reason>`, `mail-needs-node`) into a message. */
function toFailure(error: unknown): Extract<Outcome, { state: 'failed' }> {
  const message = error instanceof Error ? error.message : String(error)
  const login = /gmail-login-failed:?\s*(.*)$/s.exec(message)
  if (login) return { state: 'failed', error: 'login', detail: login[1]?.trim() || undefined }
  if (message.includes('mail-needs-node')) return { state: 'failed', error: 'node' }
  return { state: 'failed', error: 'other', detail: message }
}

/**
 * Connects Gmail with an address and an app password. Quoba installs what mail needs, keeps the
 * password in the OS's secure storage, checks the sign-in and imports the inbox.
 */
export function GmailSetup(): React.JSX.Element {
  const { t } = useTranslation()
  const connectedEmail = useSettings((state) => state.settings?.sources.mail?.email)
  const probe = useSources((state) => state.probe)
  const [email, setEmail] = useState(connectedEmail ?? '')
  const [appPassword, setAppPassword] = useState('')
  const [changing, setChanging] = useState(false)
  const [outcome, setOutcome] = useState<Outcome>({ state: 'idle' })
  const working = outcome.state === 'working'

  const connect = async (): Promise<void> => {
    setOutcome({ state: 'working' })
    try {
      const result = await api.invoke('mail:connectGmail', { email: email.trim(), appPassword })
      setAppPassword('')
      setChanging(false)
      setOutcome({ state: 'done', ...result })
      void probe()
    } catch (error) {
      setOutcome(toFailure(error))
    }
  }

  const showForm = !connectedEmail || changing

  return (
    <div className="flex flex-col gap-2 text-sm text-fg-muted">
      {connectedEmail && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0">{t('sources.mail.connectedAs', { email: connectedEmail })}</p>
          {!changing && (
            <Button size="sm" onClick={() => setChanging(true)}>
              {t('sources.mail.change')}
            </Button>
          )}
        </div>
      )}
      {showForm && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (working || !email.trim() || !appPassword.trim()) return
            void connect()
          }}
        >
          <p className="m-0">
            {t('sources.mail.intro')}{' '}
            <button
              type="button"
              className="text-fg underline underline-offset-2 hover:text-fg-muted"
              onClick={() => void api.invoke('app:openExternal', { url: APP_PASSWORDS_URL })}
            >
              {t('sources.mail.createAppPassword')}
            </button>
          </p>
          <input
            className={inputClass}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t('sources.mail.emailPlaceholder')}
            aria-label={t('sources.mail.email')}
          />
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            value={appPassword}
            onChange={(event) => setAppPassword(event.target.value)}
            placeholder={t('sources.mail.appPasswordPlaceholder')}
            aria-label={t('sources.mail.appPassword')}
          />
          <Button
            type="submit"
            size="sm"
            variant="primary"
            className="self-start"
            disabled={working || !email.trim() || !appPassword.trim()}
          >
            {working ? t('sources.mail.working') : t('sources.mail.connect')}
          </Button>
        </form>
      )}
      {outcome.state === 'done' && (
        <p role="status" className="m-0 text-xs text-fg-subtle">
          {outcome.mailOff
            ? t('sources.mail.archiveBlocked')
            : outcome.syncError === undefined
              ? t('sources.mail.imported', { count: outcome.messages })
              : t('sources.mail.syncLater')}
        </p>
      )}
      {outcome.state === 'done' && outcome.syncError && (
        <p data-selectable className="m-0 text-xs break-words text-fg-faint">
          {outcome.syncError}
        </p>
      )}
      {outcome.state === 'failed' && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="m-0 text-xs text-warn">{t(`sources.mail.errors.${outcome.error}`)}</p>
          {outcome.detail && (
            <p data-selectable className="m-0 text-xs break-words text-fg-faint">
              {outcome.detail}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
