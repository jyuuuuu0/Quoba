import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultSettings } from '@shared/settings'
import { buildDatasources, buildSearchPaths, isInsideFolders, narrowToSources } from './config'

describe('buildDatasources', () => {
  it('writes only enabled, fully configured sources with their AutoRAG template', () => {
    const settings = defaultSettings('en')
    settings.sources = {
      kakaotalk: { enabled: true, description: 'Team chats' },
      discord: { enabled: false },
      obsidian: { enabled: true },
      github: { enabled: true, repos: ['jyuuuuu0/quoba'] },
      rss: { enabled: true, feeds: ['https://example.com/feed.xml'] },
      mail: { enabled: true, account: 'personal' }
    }
    expect(buildDatasources(settings)).toEqual({
      kakaotalk: { type: 'kakao', description: 'Team chats' },
      github: { type: 'github', connector: { repos: ['jyuuuuu0/quoba'], tokenEnv: 'GITHUB_TOKEN' } },
      rss: { type: 'rss', connector: { feeds: [{ url: 'https://example.com/feed.xml' }] } },
      mail: {
        type: 'mailcrawl',
        connector: { account: 'personal', mailbox: 'INBOX', binaryPath: 'mailcrawl' }
      }
    })
  })

  it("keeps mail in Quoba's data folder, and reads a connected Gmail account through its config", () => {
    const settings = defaultSettings('en')
    settings.sources = { mail: { enabled: true, account: 'gmail', email: 'me@gmail.com' } }
    const dataDir = join('/data', 'Quoba')
    expect(buildDatasources(settings, {}, dataDir).mail?.connector).toEqual({
      account: 'gmail',
      mailbox: 'INBOX',
      binaryPath: 'mailcrawl',
      dataDir: join(dataDir, 'mail', 'archive'),
      himalayaConfig: join(dataDir, 'mail', 'himalaya.toml')
    })
    settings.sources = { mail: { enabled: true, account: 'personal' } }
    expect(buildDatasources(settings, {}, dataDir).mail?.connector).not.toHaveProperty('himalayaConfig')
  })

  it('searches Discord by full text, since discrawl embeddings are off by default', () => {
    const settings = defaultSettings('en')
    settings.sources = { discord: { enabled: true } }
    expect(buildDatasources(settings)).toEqual({
      discord: { type: 'discord', connector: { defaultMode: 'fts' } }
    })
  })

  it('never puts a token value in the config', () => {
    const settings = defaultSettings('en')
    settings.sources = { github: { enabled: true, repos: ['a/b'] } }
    expect(JSON.stringify(buildDatasources(settings))).not.toMatch(/ghp_|github_pat_/)
  })
})

describe('buildSearchPaths', () => {
  it('returns unique folders only when local files are enabled', () => {
    const settings = defaultSettings('en')
    settings.sources = { files: { enabled: true, paths: ['/docs', '/docs', '/work'] } }
    expect(buildSearchPaths(settings)).toEqual(['/docs', '/work'])
    settings.sources = { files: { enabled: false, paths: ['/docs'] } }
    expect(buildSearchPaths(settings)).toEqual([])
  })
})

describe('narrowToSources', () => {
  const config = { searchPaths: ['/docs'], datasources: { kakao: {}, discord: {}, slack: {} } }

  it('keeps everything when no source is selected', () => {
    expect(narrowToSources(config, [], '/empty')).toBe(config)
  })

  it('keeps only the selected chat sources and drops folders', () => {
    const narrowed = narrowToSources(config, ['discord'], '/empty')
    expect(Object.keys(narrowed.datasources)).toEqual(['discord'])
    expect(narrowed.searchPaths).toEqual(['/empty'])
  })

  it('keeps folders when files is selected', () => {
    const narrowed = narrowToSources(config, ['files'], '/empty')
    expect(narrowed.searchPaths).toEqual(['/docs'])
    expect(narrowed.datasources).toEqual({})
  })
})

describe('imported chats', () => {
  const base = defaultSettings('ko')
  const withImports = {
    ...base,
    sources: {
      files: { enabled: true, paths: ['/docs'] },
      kakaotalk: {
        enabled: true,
        imports: [{ room: '팀플', folder: '팀플', messages: 3, from: '', to: '', importedAt: '' }]
      }
    }
  }

  it('adds the imported chat folder only when KakaoTalk is on and has imports', () => {
    expect(buildSearchPaths(withImports, '/data/imports')).toEqual([
      '/docs',
      join('/data/imports', 'kakaotalk')
    ])
    const off = { ...withImports, sources: { ...withImports.sources, kakaotalk: { enabled: false } } }
    expect(buildSearchPaths(off, '/data/imports')).toEqual(['/docs'])
  })

  it('keeps imported chats for a KakaoTalk filter and documents for a files filter', () => {
    const config = { searchPaths: ['/docs', '/chats'], datasources: {} }
    expect(narrowToSources(config, ['kakaotalk'], '/empty', '/chats').searchPaths).toEqual(['/chats'])
    expect(narrowToSources(config, ['files'], '/empty', '/chats').searchPaths).toEqual(['/docs'])
    expect(narrowToSources(config, ['discord'], '/empty', '/chats').searchPaths).toEqual(['/empty'])
  })
})

describe('isInsideFolders', () => {
  const docs = join(process.cwd(), 'docs')
  it('keeps files inside a searched folder only', () => {
    expect(isInsideFolders(join(docs, 'a', 'b.md'), [docs])).toBe(true)
    expect(isInsideFolders(join(process.cwd(), 'downloads', 'b.md'), [docs])).toBe(false)
    expect(isInsideFolders(join(docs, 'b.md'), [])).toBe(false)
    expect(isInsideFolders(`${docs}-old${join('/', 'b.md')}`, [docs])).toBe(false)
  })
  it('never keeps a location that is not a path', () => {
    expect(isInsideFolders('files/Downloads/b.md', [docs])).toBe(false)
  })
})
