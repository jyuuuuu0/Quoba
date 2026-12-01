import type { SourceId } from './sources'

/** What the user narrows a search to. Every field is optional: empty means everything. */
export interface SearchFilters {
  sources?: SourceId[]
  /** ISO date, inclusive. */
  since?: string
  /** ISO date, exclusive. */
  until?: string
  /** Only messages the user wrote. */
  saidByMe?: boolean
}

export interface SearchRequest {
  query: string
  filters?: SearchFilters
  limit?: number
}

/** One message, note or file passage, normalized across every source. */
export interface SearchHit {
  id: string
  sourceId: SourceId
  /** Chat room, channel, mail subject, note or file name. */
  place?: string
  /** Who wrote it, as the source reports it. */
  author?: string
  /** True when the author matches one of the user's names. */
  isMe: boolean
  /** ISO timestamp, when the source has one. */
  time?: string
  text: string
  /** Opaque location AutoRAG uses for this hit. Never a raw path shown to others. */
  location: string
  score: number
}

export interface UnsearchedSource {
  /** A source id such as `kakao` or `files`, or AutoRAG's own surface name when it has no match. */
  source: string
  /** AutoRAG's reason, in English (for example "binary not found"). */
  reason: string
}

export interface SearchResponse {
  query: string
  hits: SearchHit[]
  /** Sources that did not run for this query, so results may be partial. */
  unsearched: UnsearchedSource[]
  /** True when the index is older than the sources. */
  stale: boolean
}

export interface AnswerCitation {
  number: number
  title: string
  summary: string
  excerpt?: string
  location?: string
  sourceId?: SourceId
}

export type AnswerEvent =
  | { type: 'progress'; text: string }
  | { type: 'preliminary'; answer: string; citations: AnswerCitation[] }
  | { type: 'complete'; answer: string; citations: AnswerCitation[] }
  | { type: 'error'; code: AnswerErrorCode; message: string }

/** `sign-in-again`: a sign-in is stored but Dazzi offers it no model (expired, revoked, or never finished). */
export type AnswerErrorCode = 'signed-out' | 'sign-in-again' | 'model-unavailable' | 'network' | 'unknown'

export interface IndexProgress {
  phase: string
  processed: number
  total: number
}

export interface EngineStatus {
  state: 'starting' | 'ready' | 'indexing' | 'error'
  lastIndexedAt?: string
  progress?: IndexProgress
  error?: string
}

export interface AuthStatus {
  signedIn: boolean
  email?: string
  provider: 'dazzi'
}

/** Result of checking whether a source can be connected on this computer. */
export interface SourceProbe {
  id: SourceId
  /** `unsupported`: AutoRAG does not run this source on this operating system (detail names the one it needs). */
  state: 'ready' | 'connected' | 'missing-tool' | 'needs-setup' | 'unsupported' | 'error'
  /** What the user has to do next, in plain words. */
  detail?: string
}

export type PromiseStatus = 'open' | 'done' | 'dismissed'

/** Something the user said they would do, found in their own messages. */
export interface PromiseItem {
  id: string
  hit: SearchHit
  /** ISO date of the deadline the user mentioned. */
  due?: string
  status: PromiseStatus
}
