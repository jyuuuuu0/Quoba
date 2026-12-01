/**
 * Chat exports imported from files (KakaoTalk's "Export chat" .txt), and the one-line-per-message
 * format Quoba stores them in so search can show each message with its author and time.
 */

export interface ImportedMessage {
  author: string
  /** Local time as `YYYY-MM-DDTHH:mm`, the way the export shows it (exports carry no time zone). */
  time: string
  text: string
}

export interface ParsedChat {
  room: string
  messages: ImportedMessage[]
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** `오후 3:12`, `PM 3:12`, `3:12 PM`, `15:12` → `15:12`. */
function toClock(raw: string): string | undefined {
  const text = raw.trim()
  const match = /^(오전|오후|AM|PM|am|pm)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|am|pm)?$/.exec(text)
  if (!match) return undefined
  const marker = (match[1] ?? match[4] ?? '').toUpperCase()
  let hour = Number(match[2])
  if ((marker === '오후' || marker === 'PM') && hour < 12) hour += 12
  if ((marker === '오전' || marker === 'AM') && hour === 12) hour = 0
  return `${pad(hour)}:${match[3]}`
}

const date = (year: string, month: string, day: string): string =>
  `${year}-${pad(Number(month))}-${pad(Number(day))}`

// PC: "--------------- 2024년 1월 5일 금요일 ---------------"; mobile: "2024년 1월 5일 금요일".
const DAY_LINE = /^-*\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*\S*요일\s*-*$/
// English PC export: "--------------- Friday, January 5, 2024 ---------------"
const DAY_LINE_EN = /^-*\s*\w+,\s*(\w+)\s+(\d{1,2}),\s*(\d{4})\s*-*$/
const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december'
]
// PC: "[동키] [오후 3:12] 메시지"
const PC_LINE = /^\[([^\]]+)\] \[([^\]]+)\] ?(.*)$/
// Android: "2024년 1월 5일 오후 3:12, 동키 : 메시지"
const ANDROID_LINE =
  /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s+(오전|오후)\s*(\d{1,2}:\d{2}),\s*(.+?)\s:\s?(.*)$/
// iOS: "2024. 1. 5. 오후 3:12, 동키 : 메시지"
const IOS_LINE = /^(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(오전|오후)\s*(\d{1,2}:\d{2}),\s*(.+?)\s:\s?(.*)$/
const ROOM_LINE =
  /^(?:KakaoTalk Chats with (.+)|(.+?)\s*(?:님과 카카오톡 대화|와의 카카오톡 대화|과의 카카오톡 대화))$/

/**
 * Parses a KakaoTalk chat export from the PC app (Korean or English) or the Android and iOS apps.
 * Lines that continue a multi-line message are appended to it; system lines (joins, saved date)
 * are skipped. `fallbackRoom` names the room when the export has no title line.
 */
export function parseKakaoExport(content: string, fallbackRoom: string): ParsedChat {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  let room = fallbackRoom
  let day: string | undefined
  const messages: ImportedMessage[] = []
  const push = (author: string, time: string, text: string): void => {
    messages.push({ author: author.trim(), time, text })
  }

  lines.forEach((line, index) => {
    if (index < 3) {
      const title = ROOM_LINE.exec(line.trim())
      if (title) {
        room = (title[1] ?? title[2] ?? room).trim()
        return
      }
    }
    if (/^(저장한 날짜|Date Saved)\s*:/.test(line)) return
    const dayMatch = DAY_LINE.exec(line.trim())
    if (dayMatch) {
      day = date(dayMatch[1]!, dayMatch[2]!, dayMatch[3]!)
      return
    }
    const dayEn = DAY_LINE_EN.exec(line.trim())
    if (dayEn && MONTHS.includes(dayEn[1]!.toLowerCase())) {
      day = date(dayEn[3]!, String(MONTHS.indexOf(dayEn[1]!.toLowerCase()) + 1), dayEn[2]!)
      return
    }
    const mobile = ANDROID_LINE.exec(line) ?? IOS_LINE.exec(line)
    if (mobile) {
      const clock = toClock(`${mobile[4]} ${mobile[5]}`)
      if (clock) {
        day = date(mobile[1]!, mobile[2]!, mobile[3]!)
        push(mobile[6]!, `${day}T${clock}`, mobile[7] ?? '')
        return
      }
    }
    const pc = PC_LINE.exec(line)
    if (pc && day) {
      const clock = toClock(pc[2]!)
      if (clock) {
        push(pc[1]!, `${day}T${clock}`, pc[3] ?? '')
        return
      }
    }
    // A line of its own inside a message: part of the previous message.
    const last = messages.at(-1)
    if (last && line.trim() !== '') last.text = last.text ? `${last.text}\n${line}` : line
  })

  return { room, messages: messages.filter((message) => message.text.trim() !== '') }
}

// Stored format: one message per line, continuation lines indented by two spaces.
const STORED_LINE = /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})\] (.+?): (.*)$/

// A ":" in a name would read as the separator, so names store it as "%3A" (and "%" as "%25").
function escapeAuthor(author: string): string {
  return author.replace(/%/g, '%25').replace(/:/g, '%3A')
}

function unescapeAuthor(author: string): string {
  return author.replace(/%(25|3A)/g, (_, code: string) => (code === '25' ? '%' : ':'))
}

/** One stored line for a message. Line breaks inside it become indented continuation lines. */
export function formatMessage(message: ImportedMessage): string {
  const [first = '', ...rest] = message.text.split('\n')
  const author = escapeAuthor(message.author)
  return [`[${message.time}] ${author}: ${first}`, ...rest.map((line) => `  ${line}`)].join('\n')
}

/** Reads messages back from stored text (a whole file or any chunk of one). */
export function parseStoredMessages(text: string): ImportedMessage[] {
  const messages: ImportedMessage[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = STORED_LINE.exec(line)
    if (match) {
      messages.push({ time: match[1]!, author: unescapeAuthor(match[2]!), text: match[3]! })
      continue
    }
    const last = messages.at(-1)
    if (last && line.startsWith('  ')) last.text += `\n${line.slice(2)}`
  }
  return messages
}

/** Where imported chats live under Quoba's imports folder: `<source>/<room>/<YYYY-MM-DD>.md`. */
export const IMPORTED_CHAT_PATH = /[\\/]imports[\\/](kakaotalk)[\\/]([^\\/]+)[\\/](\d{4}-\d{2}-\d{2})\.md$/

/** A folder name for a room: keeps letters in any script, drops characters file systems reject. */
export function roomFolder(room: string): string {
  const name = [...room]
    .filter((char) => char.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '')
  // Names that differ only in removed characters or past 80 characters ("팀/회의", "팀회의") get
  // their own folder; the same room always maps to the same one, so importing it again replaces it.
  return `${name || 'chat'}~${fnv1a(room)}`
}

/** The room name shown for a folder made by `roomFolder`. */
export function roomFromFolder(folder: string): string {
  return folder.replace(/~[0-9a-f]{8}$/, '')
}

/** 32-bit FNV-1a as 8 hex digits: a stable, dependency-free id (not for security). */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (const char of text) {
    hash ^= char.codePointAt(0)!
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}
