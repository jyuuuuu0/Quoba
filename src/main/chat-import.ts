import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { formatMessage, parseKakaoExport, roomFolder, type ImportedMessage } from '@shared/chat-import'
import type { ChatImport } from '@shared/settings'

/** Reads an export as text: KakaoTalk writes UTF-8, older versions UTF-16 with a byte-order mark. */
function readText(path: string): string {
  const bytes = readFileSync(path)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le')
  return bytes.toString('utf8')
}

/**
 * Imports KakaoTalk export files into `<importsDir>/kakaotalk/<room>/<YYYY-MM-DD>.md`, one file
 * per day with one line per message, which AutoRAG indexes like any folder. Importing a room
 * again replaces it, so a fresh export brings it up to date. Returns the stored chats and the
 * files that held no messages.
 */
export function importKakaoFiles(
  paths: readonly string[],
  importsDir: string
): { imported: ChatImport[]; failed: string[] } {
  const imported: ChatImport[] = []
  const failed: string[] = []
  for (const path of paths) {
    let chat
    try {
      chat = parseKakaoExport(readText(path), basename(path, extname(path)))
    } catch {
      failed.push(basename(path))
      continue
    }
    if (chat.messages.length === 0) {
      failed.push(basename(path))
      continue
    }
    const folder = roomFolder(chat.room)
    const dir = join(importsDir, 'kakaotalk', folder)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    const byDay = new Map<string, ImportedMessage[]>()
    for (const message of chat.messages) {
      const day = message.time.slice(0, 10)
      byDay.set(day, [...(byDay.get(day) ?? []), message])
    }
    for (const [day, messages] of byDay) {
      // The heading gives AutoRAG the room and date as searchable context.
      const body = [`# ${chat.room} · ${day}`, '', ...messages.map(formatMessage), ''].join('\n')
      writeFileSync(join(dir, `${day}.md`), body)
    }
    imported.push({
      room: chat.room,
      folder,
      messages: chat.messages.length,
      from: chat.messages[0]!.time,
      to: chat.messages.at(-1)!.time,
      importedAt: new Date().toISOString()
    })
  }
  return { imported, failed }
}

/** Deletes one imported room. */
export function removeImport(importsDir: string, source: 'kakaotalk', folder: string): void {
  rmSync(join(importsDir, source, roomFolder(folder)), { recursive: true, force: true })
}
