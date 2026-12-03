import { readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'

/**
 * Folders that only ever hold installed dependencies or caches. A code project's `node_modules`
 * alone can hold hundreds of thousands of files, and AutoRAG walks every file under a chosen
 * folder on each refresh.
 */
const ALWAYS_GENERATED = new Set([
  'node_modules',
  'bower_components',
  'jspm_packages',
  'Pods',
  'DerivedData',
  '__pycache__',
  'site-packages'
])

/** Build output and environments, excluded only inside a code project: a user may name a folder "build". */
const PROJECT_GENERATED = new Set(['dist', 'build', 'out', 'target', 'coverage', 'vendor', 'venv', 'env'])

/** Files that mark a folder as a code project. */
const PROJECT_MARKERS = new Set([
  'package.json',
  'Cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'pyproject.toml',
  'requirements.txt',
  'composer.json',
  'Gemfile',
  'pubspec.yaml',
  'Podfile'
])

/** Stops a runaway walk: past this many folders the rest are left as they are. */
const MAX_FOLDERS = 200_000

/**
 * Finds dependency and build folders under the chosen roots, for AutoRAG's `excludePaths`. Reads
 * folder listings only, and never descends into a folder it excludes or a hidden one (AutoRAG
 * skips those already), so it stays fast however many files the excluded folders hold.
 * `complete` is false when a folder could not be read or the walk stopped early: folders may then
 * be missing from `folders` although they still exist.
 */
export async function findGeneratedFolders(
  roots: readonly string[]
): Promise<{ folders: string[]; complete: boolean }> {
  const found: string[] = []
  const pending = [...roots]
  let visited = 0
  let complete = true
  while (pending.length > 0) {
    if (visited >= MAX_FOLDERS) {
      complete = false
      break
    }
    const dir = pending.pop() as string
    visited += 1
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      complete = false
      continue
    }
    const project = entries.some((entry) => entry.isFile() && PROJECT_MARKERS.has(entry.name))
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      if (ALWAYS_GENERATED.has(entry.name) || (project && PROJECT_GENERATED.has(entry.name))) found.push(path)
      else pending.push(path)
    }
  }
  return { folders: found.sort(), complete }
}

const isInside = (path: string, roots: readonly string[]): boolean =>
  roots.some((root) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep))

/**
 * The `excludePaths` to write: what the user (or another tool) put in AutoRAG's config is kept,
 * Quoba's own finds from the last run are replaced by this run's. When this run could not see
 * everything, last run's finds under the chosen roots are kept too rather than dropped unseen.
 */
export function mergeExcludePaths(input: {
  /** `excludePaths` currently in AutoRAG's config. */
  configured: readonly string[]
  /** What Quoba wrote there last time. */
  previous: readonly string[]
  found: { folders: readonly string[]; complete: boolean }
  roots: readonly string[]
}): string[] {
  const previous = new Set(input.previous)
  const own = input.configured.filter((path) => !previous.has(path))
  const kept = input.found.complete ? [] : input.previous.filter((path) => isInside(path, input.roots))
  return [...new Set([...own, ...input.found.folders, ...kept])].sort()
}
