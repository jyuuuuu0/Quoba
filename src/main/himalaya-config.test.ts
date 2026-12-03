import { describe, expect, it } from 'vitest'
import { gmailHimalayaConfig, slotOf } from './himalaya-config'

describe('gmailHimalayaConfig', () => {
  it('writes a Gmail IMAP account that reads its password from a command, never the password itself', () => {
    const command = [String.raw`C:\Windows\powershell.exe`, '-Command', String.raw`Get-Content 'C:\pw.bin'`]
    expect(gmailHimalayaConfig('me@gmail.com', command, 'b')).toBe(
      [
        '# quoba-password-slot = b',
        '[accounts.gmail]',
        'default = true',
        'email = "me@gmail.com"',
        'imap.server = "imaps://imap.gmail.com:993"',
        'imap.sasl.plain.username = "me@gmail.com"',
        String.raw`imap.sasl.plain.password.command = ["C:\\Windows\\powershell.exe", "-Command", "Get-Content 'C:\\pw.bin'"]`,
        ''
      ].join('\n')
    )
  })

  it('escapes quotes so an address cannot break out of its string', () => {
    expect(gmailHimalayaConfig('a"b@gmail.com', ['x'], 'a')).toContain(String.raw`email = "a\"b@gmail.com"`)
  })

  it('reads back the slot it was written with', () => {
    expect(slotOf(gmailHimalayaConfig('me@gmail.com', ['x'], 'b'))).toBe('b')
    expect(slotOf('[accounts.gmail]')).toBeUndefined()
  })
})
