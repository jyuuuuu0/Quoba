import type { AutoConnectResult, AutoSourceId } from './auto-connect'
import type {
  AnswerEvent,
  AuthStatus,
  EngineStatus,
  PromiseItem,
  PromiseStatus,
  SearchRequest,
  SearchResponse,
  SourceProbe
} from './engine'
import type { ChatImport, Settings, SettingsPatch } from './settings'

/** Result of connecting GitHub: the account and the repositories it can read, or why it failed. */
export type GithubConnection =
  | { status: 'connected'; login: string; repos: string[]; via: 'gh' | 'token' }
  /** No token saved and the GitHub CLI is not signed in. */
  | { status: 'needs-login' }
  | { status: 'invalid-token' }
  /** GitHub's rate limit: the token is fine, try again later. */
  | { status: 'rate-limited' }
  | { status: 'network' }

/** What an import did: the chats now stored, and the files that held no messages. */
export interface ChatImportResult {
  imported: ChatImport[]
  failed: string[]
  canceled: boolean
}

/** Everything the window can ask the main process for. */
export interface QuobaInvoke {
  'settings:get': { params: void; result: Settings }
  'settings:update': { params: SettingsPatch; result: Settings }
  'engine:status': { params: void; result: EngineStatus }
  'engine:refresh': { params: { force?: boolean }; result: EngineStatus }
  'search:run': { params: SearchRequest; result: SearchResponse }
  'answer:start': { params: SearchRequest; result: { requestId: string } }
  'answer:cancel': { params: { requestId: string }; result: void }
  'promises:list': { params: void; result: PromiseItem[] }
  'promises:setStatus': { params: { id: string; status: PromiseStatus }; result: void }
  'sources:probe': { params: void; result: SourceProbe[] }
  /**
   * Installs a source's companion CLI if needed (Quoba-managed tools only: discrawl) and runs its
   * first import, then re-checks sources and re-indexes.
   */
  'tools:connect': { params: { source: AutoSourceId }; result: { installed: boolean } }
  /** Connects every source this OS supports automatically; failures are reported, not thrown. */
  'tools:connectAll': { params: void; result: AutoConnectResult[] }
  /**
   * Connects Gmail with an app password (installs mailcrawl and himalaya, checks the sign-in) and
   * imports the inbox once. `syncError` is set when the sign-in worked but that first import did
   * not finish: indexing keeps importing later.
   */
  'mail:connectGmail': {
    params: { email: string; appPassword: string }
    /** `mailOff`: the old archive could not be cleared, so mail stays off for this account. */
    result: { messages: number; syncError?: string; mailOff?: boolean }
  }
  'sources:pickFolder': { params: void; result: string | null }
  /** Opens a file picker for KakaoTalk export (.txt) files and imports the chosen ones. */
  'imports:kakaotalk': { params: void; result: ChatImportResult }
  'imports:remove': { params: { source: 'kakaotalk'; folder: string }; result: void }
  'sources:setToken': { params: { sourceId: 'github'; token: string | null }; result: void }
  /** Connects with the given token, else the saved one, else the GitHub CLI's login. */
  'github:connect': { params: { token?: string }; result: GithubConnection }
  'auth:status': { params: void; result: AuthStatus }
  'auth:login': { params: void; result: AuthStatus }
  'auth:cancel': { params: void; result: void }
  'auth:logout': { params: void; result: AuthStatus }
  'app:openExternal': { params: { url: string }; result: void }
}

export type InvokeChannel = keyof QuobaInvoke

/** Pushed from the main process to the window. */
export interface QuobaEvents {
  'engine:status': EngineStatus
  answer: { requestId: string; event: AnswerEvent }
  'settings:changed': Settings
  shortcut: { action: string }
}

export type EventChannel = keyof QuobaEvents
