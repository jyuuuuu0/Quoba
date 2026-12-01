import { describe, expect, it } from 'vitest'
import { getSource } from '@shared/sources'
import { probeSource, type ProbeContext } from './probe'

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
