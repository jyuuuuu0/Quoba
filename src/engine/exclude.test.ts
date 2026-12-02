import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findGeneratedFolders } from './exclude'

let root: string | undefined

function tree(paths: string[]): string {
  root = mkdtempSync(join(tmpdir(), 'quoba-exclude-'))
  for (const path of paths) {
    const full = join(root, ...path.split('/'))
    if (path.endsWith('/')) mkdirSync(full, { recursive: true })
    else {
      mkdirSync(join(full, '..'), { recursive: true })
      writeFileSync(full, '')
    }
  }
  return root
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = undefined
})

describe('findGeneratedFolders', () => {
  it('finds dependency folders anywhere, and build output only inside a code project', async () => {
    const dir = tree([
      'app/package.json',
      'app/node_modules/react/index.js',
      'app/dist/main.js',
      'app/src/index.ts',
      'py/requirements.txt',
      'py/venv/bin/python',
      'py/pkg/__pycache__/a.pyc',
      'notes/build/plan.md',
      'notes/report.md'
    ])
    expect(await findGeneratedFolders([dir])).toEqual(
      [
        join(dir, 'app', 'dist'),
        join(dir, 'app', 'node_modules'),
        join(dir, 'py', 'pkg', '__pycache__'),
        join(dir, 'py', 'venv')
      ].sort()
    )
  })

  it('does not look inside a folder it excludes or a hidden one', async () => {
    const dir = tree([
      'a/node_modules/x/node_modules/y/index.js',
      '.git/node_modules/',
      'b/.cache/node_modules/'
    ])
    expect(await findGeneratedFolders([dir])).toEqual([join(dir, 'a', 'node_modules')])
  })

  it('skips roots that cannot be read', async () => {
    expect(await findGeneratedFolders([join(tmpdir(), 'quoba-missing-folder')])).toEqual([])
  })
})
