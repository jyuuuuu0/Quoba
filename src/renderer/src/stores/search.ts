import { create } from 'zustand'
import type {
  AnswerCitation,
  AnswerErrorCode,
  SearchFilters,
  SearchHit,
  UnsearchedSource
} from '@shared/engine'
import { api } from '@/lib/api'
import { useEngine } from './engine'
import { useNavigation } from './navigation'

export type Selection = { kind: 'hit'; hit: SearchHit } | { kind: 'citation'; citation: AnswerCitation }

export interface AnswerState {
  requestId?: string
  phase: 'idle' | 'thinking' | 'preliminary' | 'complete' | 'error'
  text: string
  progress?: string
  citations: AnswerCitation[]
  error?: AnswerErrorCode
  /** AutoRAG's own message, shown small under the friendly one so a failure can be diagnosed. */
  detail?: string
}

interface SearchState {
  query: string
  filters: SearchFilters
  hits: SearchHit[]
  partial: boolean
  unsearched: UnsearchedSource[]
  loading: boolean
  error?: string
  answer: AnswerState
  selection?: Selection
  setQuery: (query: string) => void
  setFilters: (filters: SearchFilters) => void
  select: (selection?: Selection) => void
  run: (query?: string) => Promise<void>
}

const idleAnswer: AnswerState = { phase: 'idle', text: '', citations: [] }

// Each run() gets its own id; responses from an older run are ignored, whatever the query text.
let currentRun = 0
// Set when a search ran before the index was ready, so its results can be filled in afterwards.
let ranBeforeReady = false
// The query and filters of the last submitted search. The refresh uses these, not the text box,
// which may already hold an edited query that was never submitted.
let lastRequest: { query: string; filters: SearchFilters } | undefined

export const useSearch = create<SearchState>((set, get) => ({
  query: '',
  filters: {},
  hits: [],
  partial: false,
  unsearched: [],
  loading: false,
  answer: idleAnswer,
  setQuery: (query) => set({ query }),
  setFilters: (filters) => {
    set({ filters })
    if (get().query.trim()) void get().run()
  },
  select: (selection) => {
    set({ selection })
    // Picking a result or citation should show it, even if the panel was closed.
    if (selection) useNavigation.getState().toggleContext(true)
  },
  run: async (nextQuery) => {
    const query = (nextQuery ?? get().query).trim()
    if (!query) return
    const run = ++currentRun
    const previous = get().answer.requestId
    if (previous) void api.invoke('answer:cancel', { requestId: previous })
    set({ query, loading: true, error: undefined, unsearched: [], selection: undefined, answer: idleAnswer })

    const request = { query, filters: get().filters }
    lastRequest = request
    ranBeforeReady = useEngine.getState().status.state !== 'ready'
    // Search results never need sign-in; the AI answer starts alongside them when signed in.
    // AI answers cannot be limited to my own messages, so "said by me" shows results only.
    if (useEngine.getState().auth.signedIn && !request.filters.saidByMe) {
      set({ answer: { ...idleAnswer, phase: 'thinking' } })
      api
        .invoke('answer:start', request)
        .then(({ requestId }) => {
          if (run !== currentRun) {
            void api.invoke('answer:cancel', { requestId })
            return
          }
          set((state) => ({ answer: { ...state.answer, requestId } }))
        })
        .catch(() => {
          if (run === currentRun) set({ answer: { ...idleAnswer, phase: 'error', error: 'unknown' } })
        })
    }

    try {
      const response = await api.invoke('search:run', request)
      if (run !== currentRun) return
      set((state) => ({
        hits: response.hits,
        partial: response.unsearched.length > 0,
        unsearched: response.unsearched,
        loading: false,
        // Keep a citation the user picked while results were loading; otherwise show the top hit.
        selection: state.selection ?? (response.hits[0] ? { kind: 'hit', hit: response.hits[0] } : undefined)
      }))
    } catch (error) {
      if (run !== currentRun) return
      set({
        loading: false,
        hits: [],
        unsearched: [],
        error: error instanceof Error ? error.message : String(error)
      })
    }
    // The index may have become ready while this search was loading.
    refreshAfterReady()
  }
}))

/**
 * Fetches the result list again for a search made before the index was ready. Only the list is
 * replaced: the AI answer and the user's selection stay as they are. Shared by the ready event and
 * by a search that was still loading when the index became ready.
 */
function refreshAfterReady(): void {
  if (!ranBeforeReady || useEngine.getState().status.state !== 'ready') return
  const request = lastRequest
  // Still loading: the search's own completion calls this again.
  if (!request || useSearch.getState().loading) return
  ranBeforeReady = false
  const run = currentRun
  api
    .invoke('search:run', request)
    .then((response) => {
      if (run !== currentRun) return
      useSearch.setState((current) => ({
        hits: response.hits,
        partial: response.unsearched.length > 0,
        unsearched: response.unsearched,
        // A failure from before the index was ready no longer applies.
        error: undefined,
        selection:
          current.selection ?? (response.hits[0] ? { kind: 'hit', hit: response.hits[0] } : undefined)
      }))
    })
    .catch(() => undefined)
}

useEngine.subscribe((state, previous) => {
  if (state.status.state === 'ready' && previous.status.state !== 'ready') refreshAfterReady()
})

api.on('answer', ({ requestId, event }) => {
  const { answer } = useSearch.getState()
  if (answer.requestId !== requestId) return
  switch (event.type) {
    case 'progress':
      useSearch.setState({ answer: { ...answer, progress: event.text } })
      break
    case 'preliminary':
    case 'complete':
      useSearch.setState({
        answer: {
          ...answer,
          phase: event.type,
          text: event.answer,
          citations: event.citations,
          progress: undefined
        }
      })
      break
    case 'error':
      useSearch.setState({
        answer: { ...answer, phase: 'error', error: event.code, detail: event.message, progress: undefined }
      })
      break
  }
})
