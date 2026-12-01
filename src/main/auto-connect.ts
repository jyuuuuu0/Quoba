import { type AutoSourceId } from '@shared/auto-connect'
import {
  DISCRAWL,
  installedTool,
  installTool,
  NOTCRAWL,
  runTool,
  SLACRAWL,
  TELECRAWL,
  type ToolRelease
} from './tools'

/** The CLI and the import command (desktop cache, no token) for each auto-connect source. */
const COMMANDS: Record<AutoSourceId, { tool: ToolRelease; args: string[] }> = {
  discord: { tool: DISCRAWL, args: ['wiretap'] },
  telegram: { tool: TELECRAWL, args: ['import'] },
  slack: { tool: SLACRAWL, args: ['sync', '--source', 'wiretap'] },
  notion: { tool: NOTCRAWL, args: ['sync', '--source', 'desktop'] }
}

const IMPORT_TIMEOUT_MS = 10 * 60_000

/** Installs the source's CLI when Quoba has not yet, then imports from the desktop app's cache. */
export async function connectSource(source: AutoSourceId): Promise<{ installed: boolean }> {
  const { tool, args } = COMMANDS[source]
  const installed = !installedTool(tool)
  if (installed) await installTool(tool)
  // Reads the desktop app's local data read-only: nothing is sent anywhere.
  await runTool(tool, args, IMPORT_TIMEOUT_MS)
  return { installed }
}

/** A short reason from a failed CLI run: its last stderr line, else the error message. */
export function failureReason(error: unknown): string {
  const stderr = (error as { stderr?: string } | undefined)?.stderr?.trim()
  const last = stderr?.split(/\r?\n/).at(-1)?.trim()
  return (last || (error instanceof Error ? error.message : String(error))).slice(0, 300)
}
