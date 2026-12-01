import { describe, expect, it } from 'vitest'
import { pickArchive } from './release'

const tool = { name: 'discrawl', version: '0.21.0' }
const sums = [
  'aaa  discrawl_0.21.0_darwin_arm64.tar.gz',
  'BBB *discrawl_0.21.0_windows_amd64.zip',
  'ccc  discrawl_0.21.0_windows_amd64.zip.sbom.json'
].join('\n')

describe('pickArchive', () => {
  it('finds the archive for an OS and CPU, tar.gz or zip', () => {
    expect(pickArchive(sums, tool, 'darwin', 'arm64')).toEqual({
      archive: 'discrawl_0.21.0_darwin_arm64.tar.gz',
      sha256: 'aaa'
    })
    expect(pickArchive(sums, tool, 'windows', 'amd64')).toEqual({
      archive: 'discrawl_0.21.0_windows_amd64.zip',
      sha256: 'bbb'
    })
  })

  it('returns nothing when the release has no build for the target', () => {
    expect(pickArchive(sums, tool, 'linux', 'amd64')).toBeUndefined()
  })
})
