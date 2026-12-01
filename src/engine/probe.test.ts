import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getSource } from '@shared/sources'
import { join } from 'node:path'
import { findNpmScript, probeSource, type ProbeContext } from './probe'

const base: ProbeContext = {
  platform: 'win32',
  env: { PATH: '' },
  workspace: '/autorag',
  exists: () => false,
  executable: () => undefined
}

describe('probeSource', () => {
  it('marks KakaoTalk unsupported outside macOS', () => {
    expect(probeSource(getSource('kakaotalk'), true, base).state).toBe('unsupported')
  })

  it('reports a missing CLI', () => {
    const probe = probeSource(getSource('notion'), true, base)
    expect(probe.state).toBe('missing-tool')
    expect(probe.detail).toContain('notcrawl')
  })

  it("finds discrawl's archive in LOCALAPPDATA on Windows", () => {
    const db = join('C:\\Users\\me\\AppData\\Local', 'discrawl', 'discrawl.db')
    const context = {
      ...base,
      env: { PATH: '', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
      executable: () => 'C:\\bin\\discrawl.exe',
      exists: (path: string) => path === db
    }
    expect(probeSource(getSource('discord'), true, context).state).toBe('connected')
  })

  it('asks for setup when discrawl has no archive yet', () => {
    const probe = probeSource(getSource('discord'), true, { ...base, executable: () => '/bin/discrawl' })
    expect(probe.state).toBe('needs-setup')
  })

  it('asks for setup when lazykatok has no archive on macOS', () => {
    const context = { ...base, platform: 'darwin' as const, executable: () => '/bin/lazykatok' }
    expect(probeSource(getSource('kakaotalk'), true, context).state).toBe('needs-setup')
    expect(probeSource(getSource('kakaotalk'), true, { ...context, exists: () => true }).state).toBe(
      'connected'
    )
  })

  it('is connected when enabled and runnable, ready otherwise', () => {
    const context = { ...base, executable: () => '/bin/tool', exists: () => true }
    expect(probeSource(getSource('discord'), true, context).state).toBe('connected')
    expect(probeSource(getSource('slack'), false, context).state).toBe('ready')
  })
})

describe('findNpmScript', () => {
  const dir = 'C:\\npm'
  const files = new Set([
    join(dir, 'mailcrawl.cmd'),
    join(dir, 'node_modules', '@nomadamas', 'mailcrawl', 'dist', 'cli', 'index.js')
  ])
  const read = (path: string): string => {
    if (path === join(dir, 'node_modules', '@nomadamas', 'mailcrawl', 'package.json')) {
      return JSON.stringify({ bin: { mailcrawl: 'dist/cli/index.js' } })
    }
    throw new Error('missing')
  }

  it("finds the package's bin script beside the npm shim", () => {
    const script = findNpmScript(
      'mailcrawl',
      '@nomadamas/mailcrawl',
      { PATH: `C:\\other;${dir}` },
      (p) => files.has(p),
      read
    )
    expect(script).toBe(join(dir, 'node_modules', '@nomadamas', 'mailcrawl', 'dist', 'cli', 'index.js'))
  })

  it('ignores folders without the shim', () => {
    expect(
      findNpmScript('mailcrawl', '@nomadamas/mailcrawl', { PATH: 'C:\\other' }, (p) => files.has(p), read)
    ).toBeUndefined()
  })
})
