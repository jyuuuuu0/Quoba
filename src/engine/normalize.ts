import { IMPORTED_CHAT_PATH, parseStoredMessages, roomFromFolder } from '@shared/chat-import'
import type { AnswerCitation, SearchHit } from '@shared/engine'
import { isSourceId, SOURCES, type SourceId } from '@shared/sources'

/** The subset of AutoRAG's RetrievalResult that Quoba reads. */
export interface RawResult {
  id: string
  content: string
  source: string
  score: number
  metadata: Record<string, unknown>
}

const AUTHOR_KEYS = ['authorName', 'author', 'senderName', 'sender', 'from', 'userName', 'user', 'speaker']
const TIME_KEYS = [
  'publishedAt',
  'sourceMtimeMs',
  'timestamp',
  'sentAt',
  'date',
  'createdAt',
  'time',
  'updatedAt'
]
const PLACE_KEYS = [
  'channelName',
  'chatName',
  'roomName',
  'chatTitle',
  'conversation',
  'subject',
  'title',
  'guildName'
]

function pickString(metadata: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = metadata[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
    if (value && typeof value === 'object' && 'name' in value && typeof value.name === 'string')
      return value.name
  }
  return undefined
}

function pickTime(metadata: Record<string, unknown>): string | undefined {
  for (const key of TIME_KEYS) {
    const value = metadata[key]
    if (typeof value !== 'string' && typeof value !== 'number') continue
    // Epoch seconds are much smaller than epoch milliseconds.
    const ms = typeof value === 'number' && value < 1e12 ? value * 1000 : value
    const date = new Date(ms)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  return undefined
}

/** Maps an AutoRAG datasource id, template name or virtual path to a Quoba source. */
export function resolveSourceId(datasourceId: unknown, location: string): SourceId {
  if (typeof datasourceId === 'string') {
    if (isSourceId(datasourceId)) return datasourceId
    const byTemplate = SOURCES.find((source) => source.template === datasourceId)
    if (byTemplate) return byTemplate.id
  }
  const firstSegment = location.replace(/^[/\\]+/, '').split(/[/\\:]/)[0] ?? ''
  if (isSourceId(firstSegment)) return firstSegment
  const byTemplate = SOURCES.find((source) => source.template === firstSegment)
  return byTemplate?.id ?? 'files'
}

/**
 * Maps an AutoRAG retrieval surface (a datasource id, or a local method such as `minsync`) to a
 * Quoba source id. Unknown surfaces are returned as they are, so nothing skipped goes unreported.
 */
export function toSourceId(surface: string): string {
  if (isSourceId(surface)) return surface
  const byTemplate = SOURCES.find((source) => source.template === surface)
  if (byTemplate) return byTemplate.id
  if (/^(local|minsync|grep|files?|filesystem|everything|fsearch)\b/i.test(surface)) return 'files'
  return surface
}

function fileName(location: string): string {
  const parts = location.split(/[/\\]/).filter(Boolean)
  return parts.at(-1) ?? location
}

/** Lower-cases and strips spaces so "Dong Key" and "dongkey" match. */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '')
}

/** Removes one pair of matching quotes around a display name. */
function unquote(text: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(text)
  return quoted?.[2]?.trim() ?? text
}

/**
 * Whether a message author is the user. People go by different names in each app, so any of
 * their names counts. Mail authors look like `Name <me@example.com>`: a saved address or a saved
 * display name matches either part.
 */
export function isMyName(author: string | undefined, myNames: readonly string[]): boolean {
  if (!author) return false
  // Split `Name <address>` only when the brackets hold an email address. In `민지 <jiyu_dev>`
  // the bracket part is not the author's address, so it must not match a saved name.
  const bracketed = /<([^>]+)>/.exec(author)?.[1]?.trim()
  const email = bracketed && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bracketed) ? bracketed : undefined
  // Strip quotes only when the same quote wraps both ends: O'Connor and 't Hooft stay intact.
  const display = email ? unquote(author.replace(/<[^>]+>/, '').trim()) : author
  // Keep the raw author too: an app name can itself contain angle brackets, like `동키 <업무>`.
  const candidates = [author, display, email].filter((part): part is string => !!part && part.trim() !== '')
  const normalized = candidates.map(normalizeName)
  return myNames.some((name) => name.trim() !== '' && normalized.includes(normalizeName(name)))
}

/**
 * Turns a search result from an imported chat file into one hit per message, so imported
 * KakaoTalk chats show who said what and when, like a connected chat app. Messages that contain
 * a query word come first; when none does (a semantic match), the chunk's messages are kept.
 */
export function expandImportedChat(
  result: RawResult,
  query: string,
  myNames: readonly string[]
): SearchHit[] | undefined {
  const path = IMPORTED_CHAT_PATH.exec(result.source)
  if (!path) return undefined
  const [, sourceId, room] = path
  const messages = parseStoredMessages(result.content)
  if (messages.length === 0) return undefined
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length >= 2)
  // No query (promise scanning) keeps every message.
  const matching =
    words.length === 0
      ? messages
      : messages.filter((message) => words.some((word) => message.text.toLowerCase().includes(word)))
  return (matching.length > 0 ? matching : messages.slice(0, 3)).map((message, index) => ({
    id: `${result.id}#${message.time}#${index}`,
    sourceId: sourceId as SourceId,
    place: roomFromFolder(room!),
    author: message.author,
    isMe: isMyName(message.author, myNames),
    time: new Date(message.time).toISOString(),
    text: message.text,
    location: result.source,
    score: result.score
  }))
}

export function toSearchHit(result: RawResult, myNames: readonly string[]): SearchHit {
  const { metadata } = result
  const sourceId = resolveSourceId(metadata['datasourceId'], result.source)
  const author = pickString(metadata, AUTHOR_KEYS)
  const self = metadata['isMine'] === true || metadata['fromMe'] === true || metadata['outgoing'] === true
  return {
    id: result.id,
    sourceId,
    place: pickString(metadata, PLACE_KEYS) ?? (sourceId === 'files' ? fileName(result.source) : undefined),
    author,
    isMe: self || isMyName(author, myNames),
    time: pickTime(metadata),
    text: result.content.trim(),
    location: result.source,
    score: result.score
  }
}

/** The subset of AutoRAG's SearchDocumentResult that Quoba reads. */
export interface RawAnswerResult {
  number: number
  title: string
  summary: string
  evidence: readonly { excerpt: string }[]
  source?: string
}

export function toCitation(result: RawAnswerResult): AnswerCitation {
  return {
    number: result.number,
    title: result.title,
    summary: result.summary,
    excerpt: result.evidence[0]?.excerpt,
    location: result.source,
    sourceId: result.source ? resolveSourceId(undefined, result.source) : undefined
  }
}
