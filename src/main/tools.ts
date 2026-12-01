import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { app } from 'electron'

/**
 * Companion CLIs Quoba installs for the user, so connecting a source does not mean opening a
 * terminal. Each one is a pinned release from its project's GitHub, checked against the release's
 * published SHA-256 before it is used.
 */
export interface ToolRelease {
  name: string
  version: string
  repo: string
  /** Archive name for an OS (`windows` | `darwin` | `linux`) and CPU (`amd64` | `arm64`). */
  archive: (os: string, arch: string) => string
}

export const DISCRAWL: ToolRelease = {
  name: 'discrawl',
  version: '0.21.0',
  repo: 'openclaw/discrawl',
  archive: (os, arch) => `discrawl_0.21.0_${os}_${arch}.${os === 'windows' ? 'zip' : 'tar.gz'}`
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
  const { os, arch } = releaseTarget()
  const archive = tool.archive(os, arch)
  const base = `https://github.com/${tool.repo}/releases/download/v${tool.version}`
  const [sums, bytes] = await Promise.all([download(`${base}/checksums.txt`), download(`${base}/${archive}`)])
  const expected = sums
    .toString('utf8')
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file === archive)?.[0]
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (!expected || expected.toLowerCase() !== actual) throw new Error(`Checksum mismatch for ${archive}`)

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
    copyFileSync(binary, target)
    if (process.platform !== 'win32') chmodSync(target, 0o755)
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
