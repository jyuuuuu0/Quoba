import { describe, expect, it } from 'vitest'
import { highlightPattern } from './highlight-pattern'

/** The parts the pattern would mark in `text`. */
function marked(query: string, text: string): string[] {
  const pattern = highlightPattern(query)
  return pattern ? text.split(pattern).filter((_, index) => index % 2 === 1) : []
}

describe('highlightPattern', () => {
  it('marks English terms as whole words only', () => {
    expect(marked('PR', 'Create a PR, then preview the Project')).toEqual(['PR'])
    expect(marked('pr', 'write-pr/SKILL.md and PR_BODY.md')).toEqual(['pr'])
  })

  it('ignores case for whole words', () => {
    expect(marked('github', 'Push to GitHub and GitHubs')).toEqual(['GitHub'])
  })

  it('keeps matching inside Korean words, where particles attach', () => {
    expect(marked('회의', '회의가 끝나고 다음 회의는 금요일')).toEqual(['회의', '회의'])
  })

  it('handles mixed queries and special characters', () => {
    expect(marked('PR 리뷰', 'PR 리뷰를 요청했다, Project 리뷰어')).toEqual(['PR', '리뷰', '리뷰'])
    expect(marked('c++', 'learning c++ today')).toEqual(['c++'])
  })

  it('skips terms shorter than two characters', () => {
    expect(highlightPattern('a 가')).toBeUndefined()
  })
})
