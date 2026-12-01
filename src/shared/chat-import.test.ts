import { describe, expect, it } from 'vitest'
import {
  formatMessage,
  parseKakaoExport,
  parseStoredMessages,
  roomFolder,
  roomFromFolder
} from './chat-import'

describe('parseKakaoExport', () => {
  it('reads a PC export with day separators and multi-line messages', () => {
    const chat = parseKakaoExport(
      [
        '\uFEFF팀플 방 님과 카카오톡 대화',
        '저장한 날짜 : 2026-11-30 14:22:31',
        '',
        '--------------- 2026년 11월 20일 금요일 ---------------',
        '[동키] [오후 3:12] 발표 자료 제가 금요일까지 만들게요',
        '[민지] [오후 3:13] 좋아',
        '장소는 도서관!',
        '[민지] [오전 12:05] 늦게 미안'
      ].join('\r\n'),
      'export'
    )
    expect(chat.room).toBe('팀플 방')
    expect(chat.messages).toEqual([
      { author: '동키', time: '2026-11-20T15:12', text: '발표 자료 제가 금요일까지 만들게요' },
      { author: '민지', time: '2026-11-20T15:13', text: '좋아\n장소는 도서관!' },
      { author: '민지', time: '2026-11-20T00:05', text: '늦게 미안' }
    ])
  })

  it('reads Android and iOS exports', () => {
    const android = parseKakaoExport('2026년 11월 20일 오후 3:12, 동키 : 내가 할게', 'room')
    const ios = parseKakaoExport('2026. 11. 20. 오전 9:05, 민지 : 확인', 'room')
    expect(android.messages).toEqual([{ author: '동키', time: '2026-11-20T15:12', text: '내가 할게' }])
    expect(ios.messages).toEqual([{ author: '민지', time: '2026-11-20T09:05', text: '확인' }])
  })

  it('reads an English PC export', () => {
    const chat = parseKakaoExport(
      ['--------------- Friday, November 20, 2026 ---------------', '[Jiyu] [3:12 PM] I will send it'].join(
        '\n'
      ),
      'room'
    )
    expect(chat.messages).toEqual([{ author: 'Jiyu', time: '2026-11-20T15:12', text: 'I will send it' }])
  })

  it('uses the file name when the export has no title', () => {
    expect(parseKakaoExport('', 'KakaoTalk_20261130').room).toBe('KakaoTalk_20261130')
  })
})

describe('stored messages', () => {
  it('round-trips messages, including line breaks and colons in names', () => {
    const messages = [
      { author: '민지: 팀장', time: '2026-11-20T15:13', text: '좋아\n장소는 도서관!' },
      { author: '동키', time: '2026-11-20T15:14', text: '시간: 3시' },
      { author: '민지： 100%', time: '2026-11-20T15:15', text: 'ok' }
    ]
    const stored = messages.map(formatMessage).join('\n')
    expect(parseStoredMessages(stored)).toEqual([
      { author: '민지: 팀장', time: '2026-11-20T15:13', text: '좋아\n장소는 도서관!' },
      { author: '동키', time: '2026-11-20T15:14', text: '시간: 3시' },
      { author: '민지： 100%', time: '2026-11-20T15:15', text: 'ok' }
    ])
  })
})

describe('roomFolder', () => {
  it('keeps Korean and drops characters Windows rejects', () => {
    expect(roomFromFolder(roomFolder('팀플: 발표/준비?'))).toBe('팀플 발표준비')
    expect(roomFromFolder(roomFolder('  '))).toBe('chat')
  })

  it('keeps rooms apart that clean up to the same name, and the same room in one folder', () => {
    expect(roomFolder('팀/회의')).not.toBe(roomFolder('팀회의'))
    expect(roomFolder('팀회의')).toBe(roomFolder('팀회의'))
    expect(roomFolder('팀회의')).toMatch(/^팀회의~[0-9a-f]{8}$/)
  })
})

describe('room titles and names', () => {
  it('reads an English title line', () => {
    const chat = parseKakaoExport('KakaoTalk Chats with Alice\nDate Saved : 2024-01-05 15:00\n', 'file')
    expect(chat.room).toBe('Alice')
  })
})
