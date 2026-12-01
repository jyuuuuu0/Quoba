import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
 * Writes a room's day files into a temporary folder, then swaps it in for the old one, so a
 * failed write keeps the previous import intact instead of leaving it deleted or half written.
 */
function replaceRoom(dir: string, files: Map<string, string>): void {
  const stamp = `${process.pid}-${Date.now()}`
  const fresh = `${dir}.new-${stamp}`
  const old = `${dir}.old-${stamp}`
  // The backup is deleted only once the new folder is in place or the backup is back.
  let backupSafe = true
  try {
    mkdirSync(fresh, { recursive: true })
    for (const [name, body] of files) writeFileSync(join(fresh, name), body)
    if (existsSync(dir)) {
      renameSync(dir, old)
      backupSafe = false
    }
    try {
      renameSync(fresh, dir)
      backupSafe = true
    } catch (error) {
      if (existsSync(old)) {
        try {
          renameSync(old, dir)
          backupSafe = true
        } catch {
          throw new Error(`Could not restore the previous import; it is kept at ${old}`, { cause: error })
        }
      }
      throw error
    }
  } finally {
    rmSync(fresh, { recursive: true, force: true })
    if (backupSafe) rmSync(old, { recursive: true, force: true })
  }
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
    const byDay = new Map<string, ImportedMessage[]>()
    for (const message of chat.messages) {
      const day = message.time.slice(0, 10)
      const list = byDay.get(day)
      if (list) list.push(message)
      else byDay.set(day, [message])
    }
    const files = new Map<string, string>()
    for (const [day, messages] of byDay) {
      // The heading gives AutoRAG the room and date as searchable context.
      files.set(`${day}.md`, [`# ${chat.room} · ${day}`, '', ...messages.map(formatMessage), ''].join('\n'))
    }
    try {
      replaceRoom(join(importsDir, 'kakaotalk', folder), files)
    } catch {
      // Keep the rooms already imported from the other files.
      failed.push(basename(path))
      continue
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
  // Only a single folder name made by roomFolder: never a path that leaves the imports folder.
  if (!folder || folder !== basename(folder) || folder === '.' || folder === '..') {
    throw new Error('Invalid import folder')
  }
  rmSync(join(importsDir, source, folder), { recursive: true, force: true })
}
