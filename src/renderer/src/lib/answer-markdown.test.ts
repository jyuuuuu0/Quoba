import { describe, expect, it } from 'vitest'
import { parseAnswer, parseInline } from './answer-markdown'

describe('parseInline', () => {
  it('turns bold, code and citations into parts', () => {
    expect(parseInline('**무엇을** 확인할지 `x` [2]')).toEqual([
      { kind: 'strong', children: [{ kind: 'text', text: '무엇을' }] },
      { kind: 'text', text: ' 확인할지 ' },
      { kind: 'code', text: 'x' },
      { kind: 'text', text: ' ' },
      { kind: 'cite', number: 2 }
    ])
  })

  it('splits grouped citations', () => {
    expect(parseInline('[1, 3]')).toEqual([
      { kind: 'cite', number: 1 },
      { kind: 'text', text: ' ' },
      { kind: 'cite', number: 3 }
    ])
  })

  it('leaves lone asterisks and arithmetic alone', () => {
    expect(parseInline('2 * 3 * 4')).toEqual([{ kind: 'text', text: '2 * 3 * 4' }])
    expect(parseInline('snake__case__name')).toEqual([{ kind: 'text', text: 'snake__case__name' }])
  })
})

describe('parseAnswer', () => {
  it('groups paragraphs, lists and headings', () => {
    const blocks = parseAnswer('## 요약\n첫 줄\n둘째 줄\n\n- **문서**: 검색\n- 파일\n\n1. 하나\n2. 둘')
    expect(blocks.map((block) => block.kind)).toEqual(['heading', 'paragraph', 'list', 'list'])
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      lines: [[{ kind: 'text', text: '첫 줄' }], [{ kind: 'text', text: '둘째 줄' }]]
    })
    expect(blocks[2]).toMatchObject({ kind: 'list', ordered: false })
    expect(blocks[3]).toMatchObject({
      kind: 'list',
      ordered: true,
      items: [[{ text: '하나' }], [{ text: '둘' }]]
    })
  })

  it('keeps fenced code as it is', () => {
    expect(parseAnswer('```\n**not bold**\n```')).toEqual([{ kind: 'code', text: '**not bold**' }])
  })
})
