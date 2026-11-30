import clsx from 'clsx'
import { Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GithubConnection } from '@shared/ipc'
import { Button } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useSettings } from '@/stores/settings'
import { useSources } from '@/stores/sources'

const NO_REPOS: string[] = []
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/

const inputClass =
  'h-[30px] w-full rounded-control border border-line-strong bg-field px-2.5 text-base text-fg outline-none placeholder:text-fg-subtle focus:border-fg-faint'

/**
 * Connects GitHub in one click: uses the GitHub CLI's login when there is one, then lets the
 * user tick repositories from a list. A pasted token is only the fallback.
 */
export function GithubSetup(): React.JSX.Element {
  const { t } = useTranslation()
  const saved = useSettings((state) => state.settings?.sources.github?.repos ?? NO_REPOS)
  const save = useSources((state) => state.save)
  const [connection, setConnection] = useState<GithubConnection>()
  const [connecting, setConnecting] = useState(false)
  const [token, setToken] = useState('')
  const [picked, setPicked] = useState<string[]>(saved)
  const [filter, setFilter] = useState('')
  // Repositories typed in by name: the list only holds the 300 most recently pushed.
  const [added, setAdded] = useState<string[]>([])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'failed'>('idle')

  const savePicked = async (): Promise<void> => {
    setSaveState('saving')
    try {
      await save('github', (current) => {
        const before = current.repos?.length ?? 0
        // Same rule as other list sources: first pick turns it on, empty turns it off.
        const enabled = picked.length === 0 ? false : before === 0 ? true : current.enabled
        return { repos: picked, enabled }
      })
      setSaveState('idle')
    } catch {
      setSaveState('failed')
    }
  }

  const connect = async (typed?: string): Promise<void> => {
    setConnecting(true)
    try {
      setConnection(await api.invoke('github:connect', typed ? { token: typed } : {}))
      setToken('')
    } catch {
      setConnection({ status: 'network' })
    } finally {
      setConnecting(false)
    }
  }

  const repos = useMemo(() => {
    if (connection?.status !== 'connected') return []
    // Keep repositories chosen earlier visible even if they are no longer in the first 300.
    const all = [...new Set([...added, ...saved, ...connection.repos])]
    const query = filter.trim().toLowerCase()
    return query ? all.filter((repo) => repo.toLowerCase().includes(query)) : all
  }, [connection, saved, added, filter])

  // The filter box doubles as "add by name": a full owner/repo that is not listed can be added.
  const typed = filter.trim()
  const canAdd = REPO_NAME.test(typed) && !repos.some((repo) => repo.toLowerCase() === typed.toLowerCase())
  const addTyped = (): void => {
    if (!canAdd) return
    setAdded((list) => [typed, ...list])
    setPicked((list) => [...list, typed])
    setFilter('')
  }

  if (connection?.status === 'connected') {
    return (
      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm text-fg-muted">
          {t('sources.github.connectedAs', { login: connection.login })}
        </p>
        <div className="flex gap-2">
          <input
            className={inputClass}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                addTyped()
              }
            }}
            placeholder={t('sources.github.filter')}
            aria-label={t('sources.github.filter')}
          />
          {canAdd && (
            <Button size="sm" onClick={addTyped}>
              {t('sources.github.addByName', { repo: typed })}
            </Button>
          )}
        </div>
        <ul className="scroll-thin m-0 flex max-h-56 list-none flex-col overflow-y-auto rounded-control border border-line p-1">
          {repos.map((repo) => {
            const on = picked.includes(repo)
            return (
              <li key={repo}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() =>
                    setPicked((list) => (on ? list.filter((item) => item !== repo) : [...list, repo]))
                  }
                  className="flex h-7 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-hover"
                >
                  <span
                    className={clsx(
                      'flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border',
                      on ? 'border-mint bg-mint text-ink' : 'border-line-strong'
                    )}
                  >
                    {on && <Check aria-hidden="true" size={10} strokeWidth={3} />}
                  </span>
                  <span className="truncate">{repo}</span>
                </button>
              </li>
            )
          })}
          {repos.length === 0 && (
            <li className="px-2 py-1.5 text-sm text-fg-subtle">{t('sources.github.noRepos')}</li>
          )}
        </ul>
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            variant="primary"
            disabled={saveState === 'saving'}
            onClick={() => void savePicked()}
          >
            {t('common.save')}
          </Button>
          <span className="text-xs text-fg-subtle">
            {t('sources.github.pickedCount', { count: picked.length })}
          </span>
          {saveState === 'failed' && (
            <span role="alert" className="text-xs text-amber-300/90">
              {t('sources.github.saveFailed')}
            </span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5">
      {saved.length > 0 && (
        <p className="m-0 text-sm text-fg-muted">{t('sources.github.saved', { repos: saved.join(', ') })}</p>
      )}
      <Button
        size="sm"
        variant="primary"
        className="self-start"
        disabled={connecting}
        onClick={() => void connect()}
      >
        {connecting ? t('sources.github.connecting') : t('sources.github.connect')}
      </Button>
      {connection && (
        <p role="alert" className="m-0 text-sm text-fg-subtle">
          {t(`sources.github.errors.${connection.status}`)}
        </p>
      )}
      {(connection?.status === 'needs-login' || connection?.status === 'invalid-token') && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (token.trim()) void connect(token.trim())
          }}
        >
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t('sources.github.tokenPlaceholder')}
            aria-label={t('sources.github.token')}
          />
          <Button type="submit" size="sm" disabled={connecting || !token.trim()}>
            {t('sources.github.useToken')}
          </Button>
        </form>
      )}
    </div>
  )
}
