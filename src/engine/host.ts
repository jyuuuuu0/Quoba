/**
 * Engine process. Runs AutoRAG in an Electron utility process so indexing and search
 * never block the window. The main process talks to it through `EngineRequest` messages.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type {
  AnswerEvent,
  EngineStatus,
  PromiseItem,
  SearchResponse,
  SourceProbe,
  UnsearchedSource
} from '@shared/engine'
import type { Settings } from '@shared/settings'
import { isSourceId } from '@shared/sources'
import { DazziAuth } from './auth'
import { buildDatasources, buildProbeDatasources, buildSearchPaths, narrowToSources } from './config'
import { toCitation, toSearchHit, toSourceId, type RawAnswerResult, type RawResult } from './normalize'
import { extractDue, isPromise, PROMISE_QUERIES } from './promises'
import type { EngineEvent, EngineMethod, EngineMethods, EngineRequest, EngineResponse } from './protocol'

type Librarian = typeof import('@autorag/librarian') & typeof import('@autorag/librarian/core')
type Lite = ReturnType<Librarian['createAutoRAGLite']>

const port = process.parentPort
const env: NodeJS.ProcessEnv = { ...process.env }
const autoragHome = env['AUTORAG_HOME'] ?? join(tmpdir(), 'quoba-autorag')
const configPath = join(autoragHome, 'config.json')

let librarianPromise: Promise<Librarian> | undefined
let lite: Lite | undefined
let settings: Settings | undefined
let status: EngineStatus = { state: 'starting' }
let authPromise: Promise<DazziAuth> | undefined
const answers = new Map<string, AbortController>()

function librarian(): Promise<Librarian> {
  librarianPromise ??= Promise.all([import('@autorag/librarian'), import('@autorag/librarian/core')]).then(
    ([main, core]) => ({ ...core, ...main })
  )
  return librarianPromise
}

function emit(message: EngineEvent): void {
  port.postMessage(message)
}

function setStatus(next: EngineStatus): EngineStatus {
  status = next
  emit({ kind: 'event', event: 'status', data: status })
  return status
}

/** Concurrent callers share one instance, so a cancel reaches the sign-in it targets. */
function getAuth(): Promise<DazziAuth> {
  authPromise ??= DazziAuth.create((url) => emit({ kind: 'event', event: 'open-url', data: { url } })).catch(
    (error: unknown) => {
      authPromise = undefined
      throw error
    }
  )
  return authPromise
}

/** Writes AutoRAG's config from Quoba's settings and rebuilds the model-free runtime. */
/**
 * Sources whose companion CLI the last probe could not find. They stay switched on in settings
 * (the user may install the tool later) but are left out of AutoRAG's config, so indexing and
 * search do not fail on them every time.
 */
let missingTools = new Set<string>()
let probedOnce = false

/** Enabled sources AutoRAG cannot run because their CLI is missing. */
function enabledMissing(): string[] {
  return settings ? Object.keys(buildDatasources(settings)).filter((id) => missingTools.has(id)) : []
}

async function configure(next: Settings): Promise<void> {
  settings = next
  const lib = await librarian()
  // With no folders chosen, point AutoRAG at an empty folder so it indexes chats and mail only.
  const emptyRoot = join(autoragHome, 'empty')
  mkdirSync(emptyRoot, { recursive: true })
  const chosen = buildSearchPaths(next)
  const searchPaths = chosen.length > 0 ? chosen : [emptyRoot]
  if (!existsSync(configPath)) lib.writeDefaultConfig(configPath, { searchPaths }, { env, cwd: autoragHome })
  // writeDefaultConfig pins the AI provider that was available when the file was created
  // (OpenRouter before sign-in). Drop those pins so AutoRAG picks Dazzi once the user signs in.
  const { jev: _jev, queryDecomposition: _queryDecomposition, ...raw } = lib.readRawConfigObject(configPath)
  const datasources = Object.fromEntries(
    Object.entries(buildDatasources(next)).filter(([id]) => !missingTools.has(id))
  )
  lib.writeConfigObject(configPath, { ...raw, searchPaths, datasources })
  lite = lib.createAutoRAGLite({ env, cwd: autoragHome })
  if (status.state === 'starting') setStatus({ state: 'ready' })
  // Check the CLIs once per launch, without blocking startup, so a missing one is skipped even
  // if the user never opens the Sources screen.
  if (!probedOnce && Object.keys(buildDatasources(next)).length > 0) {
    probedOnce = true
    probeSources().catch((error: unknown) => console.error('Source check failed', error))
  }
}

function requireLite(): Lite {
  if (!lite) throw new Error('Engine is not configured yet')
  return lite
}

// Refreshes run one at a time, so an earlier run cannot report `ready` while a later one indexes.
let refreshQueue: Promise<unknown> = Promise.resolve()

function refresh(force = false): Promise<EngineStatus> {
  const run = refreshQueue.then(() => runRefresh(force))
  refreshQueue = run.catch(() => undefined)
  return run
}

async function runRefresh(force: boolean): Promise<EngineStatus> {
  const runtime = requireLite()
  setStatus({ ...status, state: 'indexing', progress: undefined, error: undefined })
  try {
    await runtime.refresh(force, {
      onProgress: (progress) => {
        if ('processed' in progress && 'total' in progress) {
          setStatus({
            ...status,
            state: 'indexing',
            progress: { phase: progress.phase, processed: progress.processed, total: progress.total }
          })
        }
      }
    })
    return setStatus({ state: 'ready', lastIndexedAt: new Date().toISOString() })
  } catch (error) {
    return setStatus({ ...status, state: 'error', progress: undefined, error: String(error) })
  }
}

async function search(params: EngineMethods['search']['params']): Promise<SearchResponse> {
  const runtime = requireLite()
  const filters = params.filters ?? {}
  const limit = params.limit ?? 30
  const sources = filters.sources ?? []
  // AutoRAG rejects the whole search if one selected id is not a running datasource (for example a
  // chat app that failed to start), so search the ones it knows and report the rest as skipped.
  const known = new Set(runtime.listDatasources().map((datasource) => datasource.datasourceId))
  const wanted = sources.filter((id) => id !== 'files')
  // Sources left out because their CLI is missing are reported once, with a reason the screen can
  // turn into "install this tool"; anything else not running is reported as such.
  const missing = (sources.length > 0 ? wanted : enabledMissing()).filter((id) => missingTools.has(id))
  const skipped: UnsearchedSource[] = [
    ...missing.map((source) => ({ source, reason: 'binary-missing' })),
    ...wanted
      .filter((id) => !known.has(id) && !missingTools.has(id))
      .map((source) => ({ source, reason: 'not running' }))
  ]
  const selection =
    sources.length > 0
      ? { datasourceIds: wanted.filter((id) => known.has(id)), local: sources.includes('files') }
      : undefined
  if (selection && selection.datasourceIds.length === 0 && !selection.local) {
    return { query: params.query, hits: [], unsearched: skipped, stale: false }
  }
  const { results, unsearched } = await runtime.searchSelected(params.query, selection, {
    // "Said by me" filters after retrieval, so fetch more to keep enough hits.
    topK: filters.saidByMe ? limit * 3 : limit,
    ...(filters.since ? { since: Date.parse(filters.since) } : {}),
    ...(filters.until ? { until: Date.parse(filters.until) } : {})
  })
  let hits = (results as RawResult[]).map((result) => toSearchHit(result, params.myNames))
  if (filters.saidByMe) hits = hits.filter((hit) => hit.isMe)
  return {
    query: params.query,
    hits: hits.slice(0, limit),
    unsearched: [
      ...skipped,
      ...unsearched.map((surface) => ({ source: toSourceId(surface.surface), reason: surface.reason }))
    ],
    stale: false
  }
}

/** Collects the user's own promises by searching for commitment phrases and filtering by rules. */
async function promises({ myNames }: { myNames: string[] }): Promise<Omit<PromiseItem, 'status'>[]> {
  const runtime = requireLite()
  const found = new Map<string, Omit<PromiseItem, 'status'>>()
  const seen = new Set<string>()
  for (const query of PROMISE_QUERIES) {
    const { results } = await runtime.searchSelected(query, undefined, { topK: 60 })
    for (const result of results as RawResult[]) {
      const hit = toSearchHit(result, myNames)
      if (!hit.isMe || seen.has(hit.id)) continue
      seen.add(hit.id)
      // A chat chunk can hold several lines and several promises; keep each one separately.
      // The line number keeps ids stable, so each promise is completed or dismissed on its own.
      hit.text.split(/\n+/).forEach((line, index) => {
        if (!isPromise(line)) return
        const due = extractDue(line, hit.time ? new Date(hit.time) : new Date())
        const id = `${hit.id}#${index}`
        found.set(id, {
          id,
          hit: { ...hit, text: line.trim() },
          ...(due ? { due: due.toISOString() } : {})
        })
      })
    }
  }
  return [...found.values()]
}

function answerError(error: unknown, signedIn: boolean): AnswerEvent {
  const message = error instanceof Error ? error.message : String(error)
  if (!signedIn) return { type: 'error', code: 'signed-out', message }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|fetch failed/i.test(message))
    return { type: 'error', code: 'network', message }
  // Dazzi rejects an expired or revoked sign-in with 401/403.
  const status = (error as { status?: unknown } | undefined)?.status
  if (status === 401 || status === 403 || /No model configured/i.test(message))
    return { type: 'error', code: 'sign-in-again', message }
  if (/model|decision/i.test(message)) return { type: 'error', code: 'model-unavailable', message }
  return { type: 'error', code: 'unknown', message }
}

/** Runs AutoRAG's full librarian agent and streams its answer back as events. */
async function answer(params: EngineMethods['answer']['params']): Promise<void> {
  const send = (event: AnswerEvent): void =>
    emit({ kind: 'event', event: 'answer', data: { requestId: params.requestId, event } })
  const filters = params.filters ?? {}
  if (filters.saidByMe) {
    // The agent cannot restrict evidence by author, so refuse rather than answer from everyone's messages.
    send({ type: 'error', code: 'unknown', message: 'AI answers do not support the "said by me" filter' })
    return
  }
  const abort = new AbortController()
  answers.set(params.requestId, abort)
  let signedIn = false
  try {
    const auth = await getAuth()
    signedIn = auth.status().signedIn
    // A stored sign-in without Dazzi's model list cannot answer: fetch it first, and if Dazzi has
    // no model for this sign-in (expired or revoked), ask the user to sign in again.
    // syncModels throws Dazzi's error, which answerError below classifies (network, revoked sign-in).
    if (signedIn && !(await auth.syncModels())) {
      send({ type: 'error', code: 'sign-in-again', message: 'Dazzi offers no model for this sign-in' })
      return
    }
    const lib = await librarian()
    const config = narrowToSources(
      lib.resolveConfig({ flags: {}, env, cwd: autoragHome }),
      filters.sources ?? [],
      join(autoragHome, 'empty')
    )
    const resolved = await lib.resolveAgentModel(config, { env, cwd: autoragHome })
    const agent = new lib.AutoRAGAgent({
      ...lib.buildAgentOptions(config),
      model: resolved.model,
      ...(resolved.apiKey !== undefined ? { apiKey: resolved.apiKey } : {}),
      ...(resolved.providerApiKeys !== undefined ? { providerApiKeys: resolved.providerApiKeys } : {})
    })
    const stream = agent.searchDocumentsStream(params.query, {
      signal: abort.signal,
      ...(filters.since ? { since: Date.parse(filters.since) } : {}),
      ...(filters.until ? { until: Date.parse(filters.until) } : {})
    })
    for await (const event of stream) {
      if (abort.signal.aborted) return
      if (event.type === 'progress' && event.text.trim() !== '') send({ type: 'progress', text: event.text })
      if (event.type === 'preliminary' || event.type === 'complete') {
        send({
          type: event.type,
          answer: event.response.answer,
          citations: (event.response.results as readonly RawAnswerResult[]).map(toCitation)
        })
      }
    }
  } catch (error) {
    if (!abort.signal.aborted) send(answerError(error, signedIn))
  } finally {
    answers.delete(params.requestId)
  }
}

function cliPath(): string {
  const require = createRequire(import.meta.url)
  // The package does not export ./package.json; its root entry is dist/index.js, next to dist/cli.
  return join(dirname(require.resolve('@autorag/librarian')), 'cli/index.js')
}

/** `autorag setup` checks external CLIs; a stuck check must not hang the probe forever. */
const CLI_TIMEOUT_MS = 60_000

function runCli(args: string[], extraEnv: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    // The Electron binary runs as plain Node with ELECTRON_RUN_AS_NODE.
    const child = spawn(process.execPath, [cliPath(), ...args], {
      env: { ...env, ...extraEnv, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: CLI_TIMEOUT_MS
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code === 0) resolve(stdout)
      else if (signal)
        reject(new Error(`autorag ${args[0]} stopped (${signal}), possibly after ${CLI_TIMEOUT_MS} ms`))
      else reject(new Error(stderr || `exit ${code}`))
    })
  })
}

/**
 * Asks AutoRAG which chat and notes sources this computer can run. Runs `autorag setup`
 * against a throwaway home so the probe never edits the user's real configuration.
 */
async function probeSources(): Promise<SourceProbe[]> {
  const lib = await librarian()
  const probeHome = mkdtempSync(join(tmpdir(), 'quoba-probe-'))
  try {
    const probeConfig = join(probeHome, 'config.json')
    lib.writeDefaultConfig(probeConfig, { searchPaths: [probeHome] }, { env, cwd: probeHome })
    const raw = lib.readRawConfigObject(probeConfig)
    writeFileSync(probeConfig, JSON.stringify({ ...raw, datasources: buildProbeDatasources() }))
    const output = await runCli(['setup', '--format', 'json'], { AUTORAG_HOME: probeHome })
    const report = JSON.parse(output.slice(output.indexOf('{'))) as {
      datasources?: { name: string; state: 'configured' | 'skipped' | 'blocked'; reason?: string }[]
    }
    const configured = new Set(Object.keys(settings ? buildDatasources(settings) : {}))
    const probes = (report.datasources ?? []).flatMap((entry): SourceProbe[] => {
      if (!isSourceId(entry.name)) return []
      if (entry.state === 'configured')
        return [{ id: entry.name, state: configured.has(entry.name) ? 'connected' : 'ready' }]
      if (entry.state === 'skipped') return [{ id: entry.name, state: 'missing-tool', detail: entry.reason }]
      return [{ id: entry.name, state: 'error', detail: entry.reason }]
    })
    const nextMissing = new Set(
      probes.filter((probe) => probe.state === 'missing-tool').map((probe) => probe.id)
    )
    const changed =
      nextMissing.size !== missingTools.size || [...nextMissing].some((id) => !missingTools.has(id))
    const previous = missingTools
    missingTools = nextMissing
    // A tool was installed or removed: rewrite AutoRAG's config and index what is now available.
    if (changed && settings) {
      try {
        await configure(settings)
      } catch (error) {
        // The config still reflects the old set: restore it so the next check sees the change
        // again and retries, instead of treating it as already applied.
        missingTools = previous
        throw error
      }
      void refresh().catch(() => undefined)
    }
    return probes
  } finally {
    rmSync(probeHome, { recursive: true, force: true })
  }
}

const handlers: {
  [M in EngineMethod]: (params: EngineMethods[M]['params']) => Promise<EngineMethods[M]['result']>
} = {
  configure: ({ settings: next }) => configure(next),
  refresh: ({ force }) => refresh(force),
  status: async () => status,
  search,
  answer: async (params) => {
    // answer() reports its own failures as events; never let one escape as an unhandled rejection.
    answer(params).catch((error: unknown) => console.error('Answer failed', error))
  },
  cancelAnswer: async ({ requestId }) => {
    answers.get(requestId)?.abort()
    answers.delete(requestId)
  },
  promises,
  probeSources,
  authStatus: async () => (await getAuth()).status(),
  login: async () => (await getAuth()).login(),
  cancelLogin: async () => (await getAuth()).cancel(),
  logout: async () => (await getAuth()).logout()
}

port.on('message', async ({ data }: { data: EngineRequest }) => {
  if (data?.kind !== 'request') return
  const handler = handlers[data.method] as (params: unknown) => Promise<unknown>
  let response: EngineResponse
  try {
    response = { kind: 'response', id: data.id, ok: true, result: await handler(data.params) }
  } catch (error) {
    response = {
      kind: 'response',
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
  port.postMessage(response)
})
