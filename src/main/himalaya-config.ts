import { GMAIL_ACCOUNT } from '../engine/config'

const GMAIL_IMAP = 'imaps://imap.gmail.com:993'

/** The himalaya account for Gmail over IMAP. JSON strings are valid TOML basic strings. */
export function gmailHimalayaConfig(email: string, passwordCommand: readonly string[]): string {
  const q = (value: string): string => JSON.stringify(value)
  return [
    `[accounts.${GMAIL_ACCOUNT}]`,
    'default = true',
    `email = ${q(email)}`,
    `imap.server = ${q(GMAIL_IMAP)}`,
    `imap.sasl.plain.username = ${q(email)}`,
    `imap.sasl.plain.password.command = [${passwordCommand.map(q).join(', ')}]`,
    ''
  ].join('\n')
}
