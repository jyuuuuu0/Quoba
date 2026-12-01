import clsx from 'clsx'
import { ChevronDown, FolderPlus, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AUTO_PLATFORMS, isAutoSource } from '@shared/auto-connect'
import type { SourceSettings } from '@shared/settings'
import type { SourceDefinition } from '@shared/sources'
import { Button } from '@/components/ui/Button'
import { SourceIcon } from '@/components/ui/SourceIcon'
import { Switch } from '@/components/ui/Switch'
import { useSettings } from '@/stores/settings'
import { useSources } from '@/stores/sources'
import { ToolConnect } from './ToolConnect'
import { GithubSetup } from './GithubSetup'
import { KakaoImport } from './KakaoImport'

const inputClass =
  'h-[30px] w-full rounded-control border border-line-strong bg-field px-2.5 text-base text-fg outline-none placeholder:text-fg-subtle focus:border-fg-faint'

function Badge({
  tone,
  children
}: {
  tone: 'good' | 'muted' | 'warn'
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 text-xs',
        tone === 'good' && 'text-fg-muted',
        tone === 'muted' && 'text-fg-subtle',
        tone === 'warn' && 'text-amber-300/90'
      )}
    >
      <span
        aria-hidden="true"
        className={clsx(
          'size-1.5 rounded-full',
          tone === 'good' && 'bg-mint',
          tone === 'muted' && 'bg-fg-faint',
          tone === 'warn' && 'bg-amber-300/90'
        )}
      />
      {children}
    </span>
  )
}

function FolderList({
  paths,
  onChange,
  multiple
}: {
  paths: string[]
  /** Receives an update that is applied to the latest saved list, not the one shown at click time. */
  onChange: (update: (paths: string[]) => string[]) => void
  multiple: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const pickFolder = useSources((state) => state.pickFolder)
  return (
    <div className="flex flex-col gap-1.5">
      {paths.map((path) => (
        <div key={path} className="flex items-center gap-2 rounded-control bg-field px-2.5 py-1.5 text-sm">
          <span data-selectable className="min-w-0 flex-1 truncate text-fg-muted">
            {path}
          </span>
          <button
            type="button"
            aria-label={t('sources.removeFolder')}
            onClick={() => onChange((current) => current.filter((item) => item !== path))}
            className="text-fg-subtle hover:text-fg"
          >
            <X aria-hidden="true" size={13} />
          </button>
        </div>
      ))}
      {(multiple || paths.length === 0) && (
        <Button
          size="sm"
          className="self-start"
          onClick={async () => {
            const folder = await pickFolder()
            if (!folder) return
            onChange((current) =>
              current.includes(folder) ? current : multiple ? [...current, folder] : [folder]
            )
          }}
        >
          <FolderPlus aria-hidden="true" size={13} />
          {t('sources.chooseFolder')}
        </Button>
      )}
    </div>
  )
}

/**
 * Whether a list-based source (folders, repos, feeds) is on after its list changes.
 * The first entry turns it on, an empty list turns it off, and any other edit keeps
 * the switch where the user left it.
 */
function enabledAfter(current: SourceSettings, before: number, after: number): boolean {
  if (after === 0) return false
  if (before === 0) return true
  return current.enabled
}

/** The operating system a source needs, for the "macOS only" badge. */
function osName(platform: string | undefined): string {
  if (platform === 'darwin') return 'macOS'
  if (platform === 'win32') return 'Windows'
  if (platform === 'linux') return 'Linux'
  return platform ?? ''
}

/** Setup fields for sources that need more than a switch. */
function SetupFields({ source }: { source: SourceDefinition }): React.JSX.Element | null {
  const { t } = useTranslation()
  const options = useSettings((state) => state.settings?.sources[source.id]) ?? { enabled: false }
  const save = useSources((state) => state.save)
  const [feeds, setFeeds] = useState((options.feeds ?? []).join('\n'))
  const [account, setAccount] = useState(options.account ?? '')

  switch (source.id) {
    case 'files':
    case 'obsidian':
      return (
        <FolderList
          multiple={source.id === 'files'}
          paths={options.paths ?? []}
          onChange={(update) =>
            void save(source.id, (current) => {
              const paths = update(current.paths ?? [])
              return { paths, enabled: enabledAfter(current, current.paths?.length ?? 0, paths.length) }
            })
          }
        />
      )
    case 'github':
      return <GithubSetup />
    case 'rss':
      return (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const list = feeds.split(/\s+/).filter((url) => /^https?:\/\//.test(url))
            void save('rss', (current) => ({
              feeds: list,
              enabled: enabledAfter(current, current.feeds?.length ?? 0, list.length)
            }))
          }}
        >
          <textarea
            className={`${inputClass} h-20 py-2`}
            value={feeds}
            onChange={(event) => setFeeds(event.target.value)}
            placeholder="https://example.com/feed.xml"
            aria-label={t('sources.rss.feeds')}
          />
          <Button type="submit" size="sm" variant="primary" className="self-start">
            {t('common.save')}
          </Button>
        </form>
      )
    case 'kakaotalk':
      return <KakaoImport />
    case 'mail':
      return (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void save('mail', { account: account.trim() || 'default' })
          }}
        >
          <input
            className={inputClass}
            value={account}
            onChange={(event) => setAccount(event.target.value)}
            placeholder={t('sources.mail.accountPlaceholder')}
            aria-label={t('sources.mail.account')}
          />
          <Button type="submit" size="sm">
            {t('common.save')}
          </Button>
        </form>
      )
    default:
      return null
  }
}

export function SourceRow({ source }: { source: SourceDefinition }): React.JSX.Element {
  const { t } = useTranslation()
  const options = useSettings((state) => state.settings?.sources[source.id])
  const probe = useSources((state) => state.probes[source.id])
  const save = useSources((state) => state.save)
  const [open, setOpen] = useState(false)
  const enabled = options?.enabled === true

  const needsTool = source.setup === 'cli' && probe?.state === 'missing-tool'
  // The tool is installed but still needs a step of its own (for example signing in).
  const needsSetup = source.setup === 'cli' && probe?.state === 'needs-setup'
  // AutoRAG does not run this source on this operating system at all (KakaoTalk outside macOS).
  const unsupported = probe?.state === 'unsupported'
  // Sources Quoba installs and imports by itself on this OS keep their panel after setup, so newer
  // messages can be imported again; KakaoTalk always has one, since importing exports works anywhere.
  const auto = isAutoSource(source.id) && AUTO_PLATFORMS[source.id].includes(window.quoba.platform)
  const hasFields = source.setup !== 'cli' || source.id === 'mail' || source.id === 'kakaotalk' || auto
  const importedChats = source.id === 'kakaotalk' ? (options?.imports?.length ?? 0) : 0
  // Folder, repo and feed sources can be switched off without losing what was entered.
  const hasConfig =
    (options?.paths?.length ?? 0) + (options?.repos?.length ?? 0) + (options?.feeds?.length ?? 0) > 0
  let badge: React.ReactNode = null
  // A failed check wins over "enabled": the switch only says the source is selected, not that it works.
  // Imported chats make the source usable even where its live connection is not.
  if (importedChats > 0 && enabled)
    badge = <Badge tone="good">{t('sources.state.imported', { count: importedChats })}</Badge>
  else if (unsupported)
    badge = <Badge tone="muted">{t('sources.state.unsupported', { os: osName(probe?.detail) })}</Badge>
  else if (needsTool) badge = <Badge tone="warn">{t('sources.state.needsTool', { tool: source.cli })}</Badge>
  else if (needsSetup) badge = <Badge tone="warn">{t('sources.state.needsSetup')}</Badge>
  else if (probe?.state === 'error') badge = <Badge tone="warn">{t('sources.state.error')}</Badge>
  // Not checked yet: say so rather than claim a connection nobody verified.
  else if (enabled && source.setup === 'cli' && !probe)
    badge = <Badge tone="muted">{t('sources.state.checking')}</Badge>
  else if (enabled) badge = <Badge tone="good">{t('sources.state.connected')}</Badge>
  else if (probe?.state === 'ready') badge = <Badge tone="muted">{t('sources.state.ready')}</Badge>

  return (
    <li className="border-b border-line last:border-b-0">
      <div className="flex items-center gap-3 py-3">
        <SourceIcon source={source.id} size={20} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            {t(`sourceNames.${source.id}`)}
            {badge}
          </span>
          <span className="truncate text-sm text-fg-subtle">{t(`sources.about.${source.id}`)}</span>
        </div>
        {(hasFields || needsTool || needsSetup) && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex items-center gap-1 rounded-control px-2 py-1 text-sm text-fg-muted hover:bg-hover hover:text-fg"
          >
            {source.id === 'kakaotalk'
              ? t('sources.kakao.open')
              : needsTool || needsSetup
                ? t('sources.howToConnect')
                : t('sources.configure')}
            <ChevronDown
              aria-hidden="true"
              size={13}
              className={clsx('transition-transform', open && 'rotate-180')}
            />
          </button>
        )}
        {(source.setup === 'cli' || hasConfig) && (
          <Switch
            // An unsupported source is shown off and locked; the saved choice is kept as it is.
            checked={enabled && (!unsupported || importedChats > 0)}
            disabled={importedChats === 0 && (unsupported || (!enabled && needsTool))}
            label={t('sources.toggle', { name: t(`sourceNames.${source.id}`) })}
            onChange={(checked) => void save(source.id, { enabled: checked })}
          />
        )}
      </div>
      {open && (
        <div className="flex flex-col gap-3 pb-4 pl-8">
          {auto && isAutoSource(source.id) && <ToolConnect source={source.id} installed={!needsTool} />}
          {needsTool && !auto && (
            <div className="flex flex-col gap-1.5 text-sm text-fg-muted">
              <p className="m-0">{t('sources.installHelp', { tool: source.cli })}</p>
              {source.cliPackage && (
                <code data-selectable className="self-start rounded-control bg-field px-2 py-1 text-fg">
                  npm install -g {source.cliPackage}
                </code>
              )}
              {probe?.detail && <p className="m-0 text-xs text-fg-subtle">{probe.detail}</p>}
            </div>
          )}
          {needsSetup && !auto && (
            <div className="flex flex-col gap-1.5 text-sm text-fg-muted">
              <p className="m-0">{t('sources.setupHelp', { tool: source.cli })}</p>
              {probe?.detail && <p className="m-0 text-xs text-fg-subtle">{probe.detail}</p>}
            </div>
          )}
          {hasFields && !auto && <SetupFields source={source} />}
        </div>
      )}
    </li>
  )
}
