import { describe, expect, it } from 'vitest'
import { classifySkip } from './skip-reason'

describe('classifySkip', () => {
  it('recognizes a missing companion CLI', () => {
    expect(
      classifySkip(
        'AggregateError: DatasourceCliError: discord status failed (binary-missing, no exit code): the discrawl binary could not be found'
      )
    ).toBe('missing-tool')
    expect(classifySkip('binary-missing')).toBe('missing-tool')
  })

  it('recognizes a missing embedding model', () => {
    expect(
      classifySkip(
        'DatasourceCliError: mailcrawl search --mode hybrid failed (embedding-unavailable, no exit code): no embedding endpoint is available'
      )
    ).toBe('model')
  })

  it('keeps other reasons apart', () => {
    expect(classifySkip('not running')).toBe('not-running')
    expect(classifySkip('needs-setup')).toBe('needs-setup')
    expect(classifySkip('unsupported-platform')).toBe('unsupported')
    expect(classifySkip('timeout after 30s')).toBe('other')
  })
})
