import type { ToolRelease } from './tools'

/**
 * Picks this OS and CPU's archive and its SHA-256 from a release's checksum file
 * (`<sha256>  <name>_<version>_<os>_<arch>.tar.gz|zip` per line).
 */
export function pickArchive(
  sums: string,
  tool: Pick<ToolRelease, 'name' | 'version'>,
  os: string,
  arch: string
): { archive: string; sha256: string } | undefined {
  const wanted = new Set(['tar.gz', 'zip'].map((ext) => `${tool.name}_${tool.version}_${os}_${arch}.${ext}`))
  for (const line of sums.split(/\r?\n/)) {
    const [sha256, file] = line.trim().split(/\s+/)
    const archive = file?.replace(/^\*/, '')
    if (sha256 && archive && wanted.has(archive)) return { archive, sha256: sha256.toLowerCase() }
  }
  return undefined
}
