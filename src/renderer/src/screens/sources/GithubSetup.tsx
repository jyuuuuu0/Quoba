import clsx from 'clsx'
import { Check } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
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

/** GitHub repository names are case-insensitive, so compare them by this key. */
const key = (repo: string): string => repo.toLowerCase()

/** Merges lists, keeping the first spelling of each repository. */
function uniqueRepos(...lists: string[][]): string[] {
  const seen = new Map<string, string>()
  for (const repo of lists.flat()) if (!seen.has(key(repo))) seen.set(key(repo), repo)
  return [...seen.values()]
}

/**
 * Connects GitHub in one click: uses the GitHub CLI's login when there is one, then lets the
 * user tick repositories from a list. A pasted token is only the fallback. Repositories already
 * saved can be edited even while GitHub cannot be reached.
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
  // Lets a connected user switch to another token, e.g. one with access to more repositories.
  const [replacing, setReplacing] = useState(false)
  // Once a token was submitted, keep its form until a connect succeeds, even if the box is cleared.
  const [usedTokenForm, setUsedTokenForm] = useState(false)
  // Only the latest attempt may update the screen.
  const latest = useRef(0)
  const connected = connection?.status === 'connected'

  const connect = async (typed?: string): Promise<void> => {
    const attempt = ++latest.current
    setConnecting(true)
    try {
      const result = await api.invoke('github:connect', typed ? { token: typed } : {})
      if (attempt !== latest.current) return
      setConnection(result)
      // Clear the typed token only once it worked, so a failed attempt can be retried as is.
      if (result.status === 'connected') {
        setToken('')
        setReplacing(false)
        setUsedTokenForm(false)
      }
    } catch {
      if (attempt === latest.current) setConnection({ status: 'network' })
    } finally {
      if (attempt === latest.current) setConnecting(false)
    }
  }

  const tokenForm = (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        // Enter bypasses the disabled button; never run two connects at once.
        if (connecting || !token.trim()) return
        setUsedTokenForm(true)
        void connect(token.trim())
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
  )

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

  // Saved and typed repositories are always listed; the account's own list joins once connected.
  const all = useMemo(
    () => uniqueRepos(added, saved, connected ? connection.repos : []),
    [added, saved, connected, connection]
  )
  const query = filter.trim().toLowerCase()
  const shown = query ? all.filter((repo) => key(repo).includes(query)) : all
  const pickedKeys = new Set(picked.map(key))

  // The filter box doubles as "add by name": a full owner/repo that is not listed can be added.
  const typed = filter.trim()
  const canAdd = REPO_NAME.test(typed) && !all.some((repo) => key(repo) === key(typed))
  const addTyped = (): void => {
    if (!canAdd) return
    setAdded((list) => [typed, ...list])
    setPicked((list) => uniqueRepos(list, [typed]))
    setFilter('')
  }
  const toggle = (repo: string): void =>
    setPicked((list) =>
      pickedKeys.has(key(repo)) ? list.filter((item) => key(item) !== key(repo)) : [...list, repo]
    )

  return (
    <div className="flex flex-col gap-2.5">
      {connected ? (
        <>
          <div className="flex items-center gap-3">
            <p className="m-0 flex-1 text-sm text-fg-muted">
              {t('sources.github.connectedAs', { login: connection.login })}
            </p>
            <Button size="sm" variant="ghost" onClick={() => setReplacing((open) => !open)}>
              {t('sources.github.changeToken')}
            </Button>
          </div>
          {replacing && tokenForm}
        </>
      ) : (
        <>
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
          {/* Show the form whenever a token is needed or one was already tried, so any failed attempt
              can be retried or replaced, even after clearing the box. */}
          {(replacing ||
            usedTokenForm ||
            token.trim() !== '' ||
            connection?.status === 'needs-login' ||
            connection?.status === 'invalid-token') &&
            tokenForm}
        </>
      )}

      {(connected || all.length > 0) && (
        <>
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
            {shown.map((repo) => {
              const on = pickedKeys.has(key(repo))
              return (
                <li key={key(repo)}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(repo)}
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
            {shown.length === 0 && (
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
        </>
      )}
    </div>
  )
}
