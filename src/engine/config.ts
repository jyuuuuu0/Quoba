import { isAbsolute, join, relative, resolve } from 'node:path'
import type { Settings, SourceSettings } from '@shared/settings'
import { getSource, SOURCES, type SourceId } from '@shared/sources'

type DatasourceEntry = { type: string; description?: string; connector?: Record<string, unknown> }

/** CLI paths that replace a source's default command (an npm package's script on Windows). */
export type CliPaths = Partial<Record<SourceId, string>>

/** The account name Quoba gives a Gmail account in its himalaya config. */
export const GMAIL_ACCOUNT = 'gmail'

/**
 * Where mail lives under Quoba's data folder: mailcrawl's archive, and the himalaya config the
 * Gmail connection writes. Without a data folder mailcrawl would use `.mailcrawl` in whatever
 * folder it was started from.
 */
export function mailPaths(dataDir: string): { archive: string; himalayaConfig: string } {
  const root = join(dataDir, 'mail')
  return { archive: join(root, 'archive'), himalayaConfig: join(root, 'himalaya.toml') }
}

function connectorFor(
  id: SourceId,
  options: SourceSettings,
  cli: CliPaths,
  dataDir: string | undefined
): Record<string, unknown> | undefined {
  switch (id) {
    case 'mail': {
      const paths = dataDir === undefined ? undefined : mailPaths(dataDir)
      return {
        account: options.account ?? 'default',
        mailbox: 'INBOX',
        binaryPath: cli.mail ?? 'mailcrawl',
        ...(paths ? { dataDir: paths.archive } : {}),
        // A connected Gmail account reads through the config Quoba wrote for it.
        ...(paths && options.email ? { himalayaConfig: paths.himalayaConfig } : {})
      }
    }
    case 'obsidian':
      return options.paths?.[0] ? { vaultPath: options.paths[0] } : undefined
    case 'github':
      // Only the variable name is stored; the token itself lives in the OS keychain.
      return options.repos?.length ? { repos: options.repos, tokenEnv: 'GITHUB_TOKEN' } : undefined
    case 'rss':
      return options.feeds?.length ? { feeds: options.feeds.map((url) => ({ url })) } : undefined
    case 'browser':
      return { semantic: true }
    case 'discord':
      // discrawl's embeddings are off unless the user enables [search.embeddings] themselves, and
      // AutoRAG's default hybrid mode then fails every search that has no keyword match with
      // "embeddings are disabled". Full-text search needs no embeddings.
      return { defaultMode: 'fts' }
    default:
      return {}
  }
}

/**
 * AutoRAG `datasources` entries for every enabled, fully configured source. `dataDir` is Quoba's
 * data folder, where mail is kept.
 */
export function buildDatasources(
  settings: Settings,
  cli: CliPaths = {},
  dataDir?: string
): Record<string, DatasourceEntry> {
  const entries: Record<string, DatasourceEntry> = {}
  for (const source of SOURCES) {
    if (source.id === 'files') continue
    const options = settings.sources[source.id]
    if (!options?.enabled) continue
    const connector = connectorFor(source.id, options, cli, dataDir)
    if (connector === undefined) continue
    entries[source.id] = {
      type: getSource(source.id).template,
      ...(options.description ? { description: options.description } : {}),
      ...(Object.keys(connector).length > 0 ? { connector } : {})
    }
  }
  return entries
}

/** Where imported KakaoTalk chats are stored under Quoba's imports folder. */
export function importedChatRoot(importsDir: string): string {
  return join(importsDir, 'kakaotalk')
}

/**
 * Folders AutoRAG indexes directly: the user's document folders, plus imported KakaoTalk chats
 * when that source is on and has imports.
 */
export function buildSearchPaths(settings: Settings, importsDir?: string): string[] {
  const files = settings.sources.files
  const paths = files?.enabled ? [...(files.paths ?? [])] : []
  const kakao = settings.sources.kakaotalk
  if (importsDir && kakao?.enabled && (kakao.imports?.length ?? 0) > 0)
    paths.push(importedChatRoot(importsDir))
  return [...new Set(paths)]
}

/**
 * Narrows AutoRAG's config to the sources a search asked for, so AI answers honour the same
 * source filter as plain search. No selection leaves the config unchanged.
 */
export function narrowToSources<
  T extends { searchPaths: string[]; datasources?: Readonly<Record<string, unknown>> }
>(config: T, sources: readonly string[], emptyRoot: string, chatRoot?: string): T {
  if (sources.length === 0) return config
  const datasources = Object.fromEntries(
    Object.entries(config.datasources ?? {}).filter(([id]) => sources.includes(id))
  )
  // Imported chats live in a folder but belong to their chat source, not to "files".
  const isChat = (path: string): boolean => chatRoot !== undefined && path === chatRoot
  const searchPaths = config.searchPaths.filter((path) =>
    isChat(path) ? sources.includes('kakaotalk') : sources.includes('files')
  )
  return {
    ...config,
    searchPaths: searchPaths.length > 0 ? searchPaths : [emptyRoot],
    datasources
  }
}

/**
 * Whether a file result lies inside one of the folders searched now. AutoRAG keeps its copies of
 * folders it no longer searches (one the user removed, or every folder once "files" is off) and
 * still returns them, with the original file's path as their location.
 */
export function isInsideFolders(location: string, folders: readonly string[]): boolean {
  if (!isAbsolute(location)) return false
  return folders.some((folder) => {
    const rel = relative(resolve(folder), resolve(location))
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
  })
}
