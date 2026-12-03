import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { app } from 'electron'
import { pickArchive } from './release'

/**
 * Companion CLIs Quoba installs for the user, so connecting a source does not mean opening a
 * terminal. Each one is a pinned release from its project's GitHub, checked against the release's
 * published SHA-256 before it is used.
 */
export interface ToolRelease {
  name: string
  version: string
  repo: string
  /**
   * The release's checksum file, which also lists every archive name. Several names are tried in
   * order when a project's releases have used more than one.
   */
  checksums: readonly string[]
  /** Operating systems the project publishes builds for. */
  platforms: readonly NodeJS.Platform[]
  /**
   * Where Quoba publishes its own build for an OS the project ships none for: a release of this
   * repository with the same archive names and checksum file (see .github/workflows).
   */
  builds?: Partial<
    Record<
      NodeJS.Platform,
      {
        repo: string
        tag: string
        /**
         * Each archive's SHA-256 by CPU, pinned here when the build was published. The release's
         * checksum file alone would let whoever can edit that release swap archive and checksum
         * together; this way a changed archive is refused.
         */
        sha256: Partial<Record<string, string>>
      }
    >
  >
  /**
   * For a project that publishes no checksum file: each archive and its SHA-256, pinned here from
   * the release's asset digests and keyed `<platform>-<arch>` as Node names them.
   */
  pinned?: Partial<Record<string, { archive: string; sha256: string }>>
}

const EVERY_OS = ['win32', 'darwin', 'linux'] as const

export const DISCRAWL: ToolRelease = {
  name: 'discrawl',
  version: '0.21.0',
  repo: 'openclaw/discrawl',
  checksums: ['checksums.txt'],
  platforms: EVERY_OS
}

export const TELECRAWL: ToolRelease = {
  name: 'telecrawl',
  version: '0.6.0',
  repo: 'openclaw/telecrawl',
  checksums: ['checksums.txt'],
  platforms: EVERY_OS
}

// No Windows build is published for slacrawl (see #41).
export const SLACRAWL: ToolRelease = {
  name: 'slacrawl',
  version: '0.12.0',
  repo: 'openclaw/slacrawl',
  // Its package workflows publish SHA256SUMS; its GoReleaser config names sha256sums.txt.
  checksums: ['SHA256SUMS', 'sha256sums.txt'],
  platforms: ['darwin', 'linux']
}

export const NOTCRAWL: ToolRelease = {
  name: 'notcrawl',
  version: '0.6.13',
  repo: 'openclaw/notcrawl',
  checksums: ['sha256sums.txt'],
  platforms: EVERY_OS,
  // notcrawl's code reads Notion's Windows cache, but it publishes no Windows build: Quoba builds
  // the same tag unchanged (.github/workflows/notcrawl-windows.yml).
  builds: {
    win32: {
      repo: 'jyuuuuu0/Quoba',
      tag: 'notcrawl-0.6.13',
      sha256: {
        amd64: '909156e8989a49be3b0a2e829b529da1f5d00341c42452587d90ddee69997eca',
        arm64: 'd4aa25da86a25714b3dcf0482e54d33fb06d76ae944741c90421369fe113a5f9'
      }
    }
  }
}

/**
 * The IMAP client mailcrawl reads mail through. Pinned to 2.x: 3.0 prints `message read --raw`
 * under `--json` in a shape mailcrawl 0.3 does not read.
 */
export const HIMALAYA: ToolRelease = {
  name: 'himalaya',
  version: '2.2.1',
  repo: 'pimalaya/himalaya',
  checksums: [],
  platforms: EVERY_OS,
  pinned: {
    'win32-x64': {
      archive: 'himalaya.x86_64-windows.zip',
      sha256: '34ef6f148834aeafa2c9a558ec144a678fb12dcfcc618786b0eaeceb52794e00'
    },
    'darwin-x64': {
      archive: 'himalaya.x86_64-darwin.tgz',
      sha256: '24e226bc6bccfeadc89608953ffc0fcb46623d1d4cd4689734cbace243cc8d2e'
    },
    'darwin-arm64': {
      archive: 'himalaya.aarch64-darwin.tgz',
      sha256: 'a5d97a1f7bbca45e58bddde3f9f17325f614c9cd6d5f17fabf38ddcb030869ab'
    },
    'linux-x64': {
      archive: 'himalaya.x86_64-linux.tgz',
      sha256: '5c5ba2724c162f82d0a0c71b6c03224ed44f8bef7b14ace5da0635d3af2665a0'
    },
    'linux-arm64': {
      archive: 'himalaya.aarch64-linux.tgz',
      sha256: '1dc21c3dd6d948929e22e5cae49b9d0b3b30ff88fafd4493fd4460c6252e9d90'
    }
  }
}

/** Where installed tools live; the engine puts this folder first on its PATH. */
export function toolsBinDir(): string {
  return join(app.getPath('userData'), 'tools', 'bin')
}

/** The PATH the engine (and AutoRAG's CLI calls) should use: Quoba's tools first. */
export function toolsPath(current = process.env.PATH ?? process.env.Path ?? ''): string {
  return [toolsBinDir(), current].filter(Boolean).join(delimiter)
}

const exe = (name: string): string => (process.platform === 'win32' ? `${name}.exe` : name)

function releaseTarget(): { os: string; arch: string } {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform as string]
  const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch as string]
  if (!os || !arch) throw new Error(`No release for ${process.platform}/${process.arch}`)
  return { os, arch }
}

/** The first checksum file the release has, trying each name in order. */
async function downloadChecksums(base: string, names: readonly string[]): Promise<Buffer> {
  let failure: unknown
  for (const name of names) {
    try {
      return await download(`${base}/${name}`)
    } catch (error) {
      failure = error
    }
  }
  throw failure ?? new Error('No checksum file configured')
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

function run(
  command: string,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) =>
        error ? reject(Object.assign(error, { stderr })) : resolve({ stdout, stderr })
    )
  })
}

/** Finds a file by name anywhere under a folder (release archives may nest a directory). */
function findFile(dir: string, name: string): string | undefined {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isFile() && entry.name === name) return path
    if (entry.isDirectory()) {
      const found = findFile(path, name)
      if (found) return found
    }
  }
  return undefined
}

/** The installed tool's path, if Quoba installed it. */
export function installedTool(tool: ToolRelease): string | undefined {
  const path = join(toolsBinDir(), exe(tool.name))
  return existsSync(path) ? path : undefined
}

/**
 * Downloads, verifies and installs a tool into Quoba's tools folder. Extracts with the system
 * `tar`, which reads both .tar.gz and .zip (Windows 10 and later ship it).
 */
export async function installTool(tool: ToolRelease): Promise<string> {
  if (!tool.platforms.includes(process.platform)) {
    throw new Error(`${tool.name} has no release for ${process.platform}`)
  }
  const own = tool.builds?.[process.platform]
  const base = own
    ? `https://github.com/${own.repo}/releases/download/${own.tag}`
    : `https://github.com/${tool.repo}/releases/download/v${tool.version}`
  const pinned = tool.pinned?.[`${process.platform}-${process.arch}`]
  const picked =
    pinned ??
    (await (async () => {
      const { os, arch } = releaseTarget()
      const fromList = pickArchive(
        (await downloadChecksums(base, tool.checksums)).toString('utf8'),
        tool,
        os,
        arch
      )
      if (fromList && own && own.sha256[arch] !== fromList.sha256) {
        throw new Error(`Checksum for ${fromList.archive} does not match the one Quoba published`)
      }
      return fromList
    })())
  if (!picked)
    throw new Error(`${tool.name} ${tool.version} has no release for ${process.platform}/${process.arch}`)
  const { archive } = picked
  const bytes = await download(`${base}/${archive}`)
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (picked.sha256 !== actual) throw new Error(`Checksum mismatch for ${archive}`)

  const work = mkdtempSync(join(tmpdir(), `quoba-${tool.name}-`))
  try {
    const archivePath = join(work, archive)
    writeFileSync(archivePath, bytes)
    const extracted = join(work, 'out')
    mkdirSync(extracted)
    await run('tar', ['-xf', archivePath, '-C', extracted], 60_000)
    const binary = findFile(extracted, exe(tool.name))
    if (!binary) throw new Error(`${exe(tool.name)} not found in ${archive}`)
    mkdirSync(toolsBinDir(), { recursive: true })
    const target = join(toolsBinDir(), exe(tool.name))
    // Copy beside the target, then rename: an interrupted install never leaves a partial file
    // where the next connect would take it for an installed tool.
    // Named per process, so two Quoba instances sharing the folder never rename each other's copy.
    const partial = `${target}.${process.pid}.partial`
    try {
      copyFileSync(binary, partial)
      if (process.platform !== 'win32') chmodSync(partial, 0o755)
      renameSync(partial, target)
    } catch (error) {
      rmSync(partial, { force: true })
      throw error
    }
    // The MIT license asks that its notice travel with every copy: keep it beside the tool.
    const license = findFile(extracted, 'LICENSE') ?? findFile(extracted, 'LICENSE.md')
    if (license) {
      const licenses = join(dirname(toolsBinDir()), 'licenses')
      mkdirSync(licenses, { recursive: true })
      copyFileSync(license, join(licenses, `${tool.name}-LICENSE.txt`))
    }
    return target
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Runs an installed tool (or one on PATH) and returns its output. */
export function runTool(
  tool: ToolRelease,
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return run(installedTool(tool) ?? tool.name, args, timeoutMs)
}
