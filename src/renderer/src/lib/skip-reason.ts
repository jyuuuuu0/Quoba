/** What kind of problem kept a source out of a search, read from AutoRAG's message. */
export type SkipKind = 'missing-tool' | 'needs-setup' | 'unsupported' | 'model' | 'not-running' | 'other'

/**
 * AutoRAG reports why a source was skipped as raw text, often an aggregate of several CLI
 * errors. Classify it so the screen can say what to do instead of showing the stack.
 */
export function classifySkip(reason: string): SkipKind {
  if (/binary-missing|binary could not be found|not found in PATH/i.test(reason)) return 'missing-tool'
  if (/^needs-setup$|native store is not present/i.test(reason.trim())) return 'needs-setup'
  if (/^unsupported-platform$|not supported on/i.test(reason.trim())) return 'unsupported'
  if (/embedding-unavailable|embedding endpoint|embedding daemon|embedder/i.test(reason)) return 'model'
  if (/^not running$/i.test(reason.trim())) return 'not-running'
  return 'other'
}
