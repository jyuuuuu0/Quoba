import { GMAIL_ACCOUNT } from '../engine/config'

const GMAIL_IMAP = 'imaps://imap.gmail.com:993'

const SLOT_LINE = /^# quoba-password-slot = ([ab])$/m

/** The password slot a config written by `gmailHimalayaConfig` reads from. */
export function slotOf(config: string): 'a' | 'b' | undefined {
  return SLOT_LINE.exec(config)?.[1] as 'a' | 'b' | undefined
}

/**
 * The himalaya account for Gmail over IMAP, noting which of Quoba's password slots it reads.
 * JSON strings are valid TOML basic strings.
 */
export function gmailHimalayaConfig(
  email: string,
  passwordCommand: readonly string[],
  slot: 'a' | 'b'
): string {
  const q = (value: string): string => JSON.stringify(value)
  return [
    `# quoba-password-slot = ${slot}`,
    `[accounts.${GMAIL_ACCOUNT}]`,
    'default = true',
    `email = ${q(email)}`,
    `imap.server = ${q(GMAIL_IMAP)}`,
    `imap.sasl.plain.username = ${q(email)}`,
    `imap.sasl.plain.password.command = [${passwordCommand.map(q).join(', ')}]`,
    ''
  ].join('\n')
}
