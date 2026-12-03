import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { z } from 'zod'
import { AUTO_SOURCES, autoSourcesFor, type AutoConnectResult } from '@shared/auto-connect'
import { LANGUAGES } from '@shared/i18n'
import type { InvokeChannel, QuobaEvents, QuobaInvoke } from '@shared/ipc'
import { SHORTCUT_ACTIONS, type ChatImport } from '@shared/settings'
import { SOURCE_IDS, type SourceId } from '@shared/sources'
import { GMAIL_ACCOUNT } from '../engine/config'
import { importKakaoFiles, removeImport } from './chat-import'
import type { EngineClient } from './engine'
import { describeAccount, ghCliToken } from './github'
import { connectSource, failureReason } from './auto-connect'
import { archiveOwnedBy, claimArchive, syncGmail, verifyGmail } from './mail'
import type { PromiseStore } from './promise-store'
import type { Secrets } from './secrets'
import type { SettingsStore } from './settings-store'

const sourceId = z.enum(SOURCE_IDS)

const searchRequest = z.object({
  query: z.string().trim().min(1).max(2000),
  limit: z.number().int().min(1).max(200).optional(),
  filters: z
    .object({
      sources: z.array(sourceId).optional(),
      since: z.iso.datetime().optional(),
      until: z.iso.datetime().optional(),
      saidByMe: z.boolean().optional()
    })
    .optional()
})

const chatImport = z.object({
  room: z.string().max(200),
  folder: z.string().max(200),
  messages: z.number().int().nonnegative(),
  from: z.string().max(40),
  to: z.string().max(40),
  importedAt: z.string().max(40)
})

const sourceSettings = z.object({
  enabled: z.boolean(),
  imports: z.array(chatImport).max(500).optional(),
  paths: z.array(z.string()).optional(),
  repos: z.array(z.string().regex(/^[\w.-]+\/[\w.-]+$/)).optional(),
  feeds: z.array(z.url({ protocol: /^https?$/ })).optional(),
  account: z.string().max(200).optional(),
  email: z.email().max(320).optional(),
  description: z.string().max(500).optional()
})

const settingsPatch = z
  .object({
    language: z.enum(LANGUAGES),
    followSystemLanguage: z.boolean(),
    launchAtLogin: z.boolean(),
    myNames: z.array(z.string().trim().min(1).max(80)).max(20),
    shortcuts: z.partialRecord(z.enum(SHORTCUT_ACTIONS), z.string().max(60).nullable()),
    globalShortcut: z.string().max(60).nullable(),
    sources: z.partialRecord(sourceId, sourceSettings),
    onboarded: z.boolean()
  })
  .partial()

export function broadcast<C extends keyof QuobaEvents>(channel: C, payload: QuobaEvents[C]): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload)
}

function handle<C extends InvokeChannel>(
  channel: C,
  handler: (params: QuobaInvoke[C]['params']) => Promise<QuobaInvoke[C]['result']> | QuobaInvoke[C]['result']
): void {
  ipcMain.handle(channel, (_event, params) => handler(params))
}

export interface IpcDeps {
  store: SettingsStore
  engine: EngineClient
  secrets: Secrets
  promises: PromiseStore
  /** Registers the global shortcut natively; false when another app already owns it. */
  registerGlobalShortcut: (accelerator: string | null) => boolean
  onSettingsChanged: (previous: ReturnType<SettingsStore['get']>) => void
}

export function registerIpc({
  store,
  engine,
  secrets,
  promises,
  registerGlobalShortcut,
  onSettingsChanged
}: IpcDeps): void {
  handle('settings:get', () => store.get())
  // Set while a Gmail connection imports into the mail archive: mail stays off until it is done.
  let importingMail = false
  handle('settings:update', (params) => {
    const previous = store.get()
    const patch = settingsPatch.parse(params)
    const mail = patch.sources?.mail
    if (mail) {
      // Only connecting Gmail decides which address the managed config and archive belong to.
      mail.email = previous.sources.mail?.email
      // Switching mail on mid-import would let AutoRAG read the archive while it is written, and
      // switching it on for a Gmail account whose archive was never claimed could index another
      // account's mail: it stays off until connecting Gmail claims the archive.
      const gmail = mail.email
      if (importingMail || (mail.enabled && gmail !== undefined && !archiveOwnedBy(gmail))) {
        mail.enabled = false
      }
    }
    // Register first, so a shortcut another app owns is never saved as if it worked.
    if (patch.globalShortcut !== undefined && !registerGlobalShortcut(patch.globalShortcut)) {
      throw new Error('global-shortcut-unavailable')
    }
    const next = store.update(patch)
    onSettingsChanged(previous)
    broadcast('settings:changed', next)
    return next
  })

  handle('engine:status', () => engine.request('status', {}))
  handle('engine:refresh', (params) => engine.request('refresh', { force: params?.force === true }))

  handle('search:run', (params) =>
    engine.request('search', { ...searchRequest.parse(params), myNames: store.get().myNames })
  )
  handle('answer:start', async (params) => {
    const requestId = randomUUID()
    await engine.request('answer', { ...searchRequest.parse(params), requestId })
    return { requestId }
  })
  handle('answer:cancel', (params) =>
    engine.request('cancelAnswer', { requestId: z.uuid().parse(params.requestId) })
  )

  handle('promises:list', async () => {
    const found = await engine.request('promises', { myNames: store.get().myNames })
    return found.map((item) => ({ ...item, status: promises.status(item.id) }))
  })
  handle('promises:setStatus', (params) => {
    const { id, status } = z
      .object({ id: z.string().min(1).max(500), status: z.enum(['open', 'done', 'dismissed']) })
      .parse(params)
    promises.set(id, status)
  })

  handle('sources:probe', () => engine.request('probeSources', {}))
  // Turns sources on after a successful import, then re-checks them and re-indexes once.
  const afterConnect = async (sources: readonly SourceId[]): Promise<void> => {
    if (sources.length > 0) {
      const previous = store.get()
      const off = sources.filter((id) => !previous.sources[id]?.enabled)
      if (off.length > 0) {
        const next = store.update({
          sources: Object.fromEntries(off.map((id) => [id, { ...previous.sources[id], enabled: true }]))
        })
        onSettingsChanged(previous)
        broadcast('settings:changed', next)
      }
    }
    // Post-processing only: a failed re-check must not hide imports that already succeeded.
    await engine.request('probeSources', {}).catch(() => undefined)
    void engine.request('refresh', {}).catch(() => undefined)
  }
  // One connect at a time: a second click while downloading must not start a parallel install.
  let connecting: Promise<unknown> | undefined
  const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
    if (connecting) return Promise.reject(new Error('Already connecting'))
    const task = run().finally(() => {
      connecting = undefined
    })
    connecting = task
    return task
  }
  handle('tools:connect', (params) => {
    const { source } = z.object({ source: z.enum(AUTO_SOURCES) }).parse(params)
    return exclusive(async () => {
      const result = await connectSource(source)
      await afterConnect([source])
      return result
    })
  })
  handle('tools:connectAll', () =>
    exclusive(async () => {
      const results: AutoConnectResult[] = []
      // One after another: each download and import is heavy, and order keeps the results readable.
      for (const source of autoSourcesFor(process.platform)) {
        try {
          await connectSource(source)
          results.push({ source, ok: true })
        } catch (error) {
          results.push({ source, ok: false, error: failureReason(error) })
        }
      }
      await afterConnect(results.filter((result) => result.ok).map((result) => result.source))
      return results
    })
  )
  handle('mail:connectGmail', (params) => {
    const { email, appPassword } = z
      .object({ email: z.email().max(320), appPassword: z.string().trim().min(1).max(200) })
      .parse(params)
    return exclusive(async () => {
      const verified = await verifyGmail(email, appPassword)
      importingMail = true
      let activated = false
      const wasOn = store.get().sources.mail?.enabled === true
      try {
        // Nothing may read the mail config or archive while they change: switch mail off, and wait
        // until the engine has adopted that and finished any indexing already running.
        // Configure even when mail is already saved off: an earlier configure may have failed and
        // left the engine with mail on.
        const before = store.get()
        const off = store.update({ sources: { mail: { ...before.sources.mail, enabled: false } } })
        if (wasOn) broadcast('settings:changed', off)
        await engine.request('configure', { settings: off })
        await engine.request('idle', {})
        await verified.activate()
        activated = true
        const connected = (enabled: boolean): void => {
          const previous = store.get()
          const next = store.update({
            sources: { mail: { ...previous.sources.mail, enabled, account: GMAIL_ACCOUNT, email } }
          })
          onSettingsChanged(previous)
          broadcast('settings:changed', next)
        }
        try {
          claimArchive(email)
        } catch (error) {
          // The sign-in is in use, but the archive may still hold another account's mail: keep
          // mail off so it is never indexed under this account.
          connected(false)
          return { messages: 0, syncError: failureReason(error), mailOff: true }
        }
        let messages = 0
        let syncError: string | undefined
        try {
          messages = await syncGmail()
        } catch (error) {
          syncError = failureReason(error)
        }
        // The sign-in was checked and the archive is this account's, so mail is on even if the first
        // import did not finish: indexing continues it.
        importingMail = false
        connected(true)
        await afterConnect([])
        return syncError === undefined ? { messages } : { messages, syncError }
      } catch (error) {
        // Failed before the checked sign-in went into use: drop it, and the old connection stays
        // as it was, switched back on if it was.
        if (!activated) {
          await verified.discard()
          if (wasOn) {
            const previous = store.get()
            const next = store.update({ sources: { mail: { ...previous.sources.mail, enabled: true } } })
            onSettingsChanged(previous)
            broadcast('settings:changed', next)
          }
        }
        throw error
      } finally {
        importingMail = false
      }
    })
  })
  // KakaoTalk export imports live next to AutoRAG's home, where the engine adds them to its folders.
  const importsDir = join(app.getPath('userData'), 'imports')
  const saveImports = (update: (current: ChatImport[]) => ChatImport[], turnOn: boolean): void => {
    const previous = store.get()
    const current = previous.sources.kakaotalk ?? { enabled: false }
    const imports = update(current.imports ?? [])
    // Importing (even a room again) turns the source on; removing leaves the switch as it was.
    const enabled = turnOn || current.enabled
    const next = store.update({ sources: { kakaotalk: { ...current, enabled, imports } } })
    onSettingsChanged(previous)
    broadcast('settings:changed', next)
  }
  handle('imports:kakaotalk', async () => {
    const picked = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'KakaoTalk', extensions: ['txt'] }]
    })
    if (picked.canceled || picked.filePaths.length === 0) return { imported: [], failed: [], canceled: true }
    const result = importKakaoFiles(picked.filePaths, importsDir)
    if (result.imported.length > 0) {
      saveImports(
        (current) => [
          ...current.filter((item) => !result.imported.some((added) => added.folder === item.folder)),
          ...result.imported
        ],
        true
      )
      void engine.request('refresh', {}).catch(() => undefined)
    }
    return { ...result, canceled: false }
  })
  handle('imports:remove', (params) => {
    const { folder } = z
      .object({ source: z.literal('kakaotalk'), folder: z.string().min(1).max(200) })
      .parse(params)
    removeImport(importsDir, 'kakaotalk', folder)
    saveImports((current) => current.filter((item) => item.folder !== folder), false)
    void engine.request('refresh', {}).catch(() => undefined)
  })
  handle('sources:pickFolder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  // Each token change finishes saving, restarting and configuring before the next one starts,
  // so a later change cannot kill the engine an earlier one is still configuring.
  let tokenUpdates: Promise<void> = Promise.resolve()
  // The token the running engine was fully configured with (`undefined`: an apply did not finish).
  // The engine starts with the saved token; connecting again after a failed apply retries it.
  let appliedToken: string | null | undefined = secrets.get('GITHUB_TOKEN') ?? null
  const applyGithubToken = (token: string | null): Promise<void> => {
    const update = tokenUpdates.then(async () => {
      appliedToken = undefined
      secrets.set('GITHUB_TOKEN', token)
      await engine.restart(secrets.env())
      await engine.request('configure', { settings: store.get() })
      appliedToken = token
    })
    tokenUpdates = update.catch(() => undefined)
    return update
  }
  handle('sources:setToken', (params) => {
    const { token } = z
      .object({ sourceId: z.literal('github'), token: z.string().max(400).nullable() })
      .parse(params)
    return applyGithubToken(token)
  })
  // Only the latest connect may save and apply its token, so the account on screen and the token
  // the engine uses always come from the same attempt.
  let latestConnect = 0
  handle('github:connect', async (params) => {
    const attempt = ++latestConnect
    const { token: typed } = z.object({ token: z.string().trim().max(400).optional() }).parse(params ?? {})
    const saved = secrets.get('GITHUB_TOKEN')
    const fromCli = typed || saved ? undefined : await ghCliToken()
    const token = typed || saved || fromCli
    if (!token) return { status: 'needs-login' } as const
    const result = await describeAccount(token, fromCli ? 'gh' : 'token')
    // Keep a token only once GitHub accepted it; the engine reads it from its environment.
    if (attempt !== latestConnect) return result
    if (result.status === 'connected' && token !== appliedToken) await applyGithubToken(token)
    return result
  })

  handle('auth:status', () => engine.request('authStatus', {}))
  handle('auth:login', () => engine.request('login', {}))
  handle('auth:cancel', () => engine.request('cancelLogin', {}))
  handle('auth:logout', () => engine.request('logout', {}))

  handle('app:openExternal', async (params) => {
    const url = z.url({ protocol: /^https$/ }).parse(params.url)
    await shell.openExternal(url)
  })
}
