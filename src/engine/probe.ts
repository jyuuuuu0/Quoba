import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import type { SourceProbe } from '@shared/engine'
import type { SourceDefinition } from '@shared/sources'

/** AutoRAG skills that run on one operating system only. */
const PLATFORM_ONLY: Partial<Record<string, NodeJS.Platform>> = { kakao: 'darwin' }

export interface ProbeContext {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  /** AutoRAG's workspace (its home), where some CLIs keep a local store. */
  workspace: string
  exists?: (path: string) => boolean
  executable?: (name: string) => string | undefined
}

/**
 * Finds a CLI on PATH the way AutoRAG does, so "installed" here means AutoRAG can run it.
 * On Windows AutoRAG looks for `<name>.exe` only.
 */
export function findExecutable(
  name: string,
  env: NodeJS.ProcessEnv,
  platform = process.platform
): string | undefined {
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, platform === 'win32' ? `${name}.exe` : name)
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // Not in this directory.
    }
  }
  return undefined
}

/** Where discrawl keeps its archive; AutoRAG skips Discord until one exists. */
function discrawlStores(workspace: string, env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME || env.USERPROFILE || homedir()
  const xdg = env.XDG_DATA_HOME
  // discrawl's platform data folder on Windows (crawlkit): %LOCALAPPDATA%\discrawl.
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
  return [
    ...(xdg && isAbsolute(xdg) ? [join(xdg, 'discrawl', 'discrawl.db')] : []),
    join(local, 'discrawl', 'discrawl.db'),
    join(home, 'Library', 'Application Support', 'discrawl', 'discrawl.db'),
    join(home, '.local', 'share', 'discrawl', 'discrawl.db'),
    join(home, '.discrawl', 'discrawl.db'),
    join(workspace, '.autorag', 'datasources', 'discrawl', 'discrawl.db')
  ]
}

/**
 * Checks one CLI-backed source with the same rules as `autorag setup` (platform, binary on PATH,
 * local store), but in-process: no embedding model is loaded, so it answers instantly.
 */
export function probeSource(source: SourceDefinition, enabled: boolean, context: ProbeContext): SourceProbe {
  const exists = context.exists ?? existsSync
  const executable =
    context.executable ?? ((name: string) => findExecutable(name, context.env, context.platform))
  const only = PLATFORM_ONLY[source.template]
  if (only && only !== context.platform) return { id: source.id, state: 'unsupported', detail: only }
  if (source.cli && executable(source.cli) === undefined) {
    return { id: source.id, state: 'missing-tool', detail: `missing ${source.cli} binary` }
  }
  if (source.template === 'discord' && !discrawlStores(context.workspace, context.env).some(exists)) {
    return { id: source.id, state: 'needs-setup', detail: 'discrawl has no archive yet: run discrawl sync' }
  }
  // lazykatok keeps its archive inside AutoRAG's workspace; setup skips KakaoTalk until it exists.
  if (
    source.template === 'kakao' &&
    !exists(join(context.workspace, '.autorag', 'datasources', 'lazykatok'))
  ) {
    return { id: source.id, state: 'needs-setup', detail: 'lazykatok has no archive yet: run lazykatok sync' }
  }
  return { id: source.id, state: enabled ? 'connected' : 'ready' }
}
