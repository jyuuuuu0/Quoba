import { describe, expect, it } from 'vitest'
import { gmailHimalayaConfig } from './himalaya-config'

describe('gmailHimalayaConfig', () => {
  it('writes a Gmail IMAP account that reads its password from a command, never the password itself', () => {
    const command = [String.raw`C:\Windows\powershell.exe`, '-Command', String.raw`Get-Content 'C:\pw.bin'`]
    expect(gmailHimalayaConfig('me@gmail.com', command)).toBe(
      [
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
    expect(gmailHimalayaConfig('a"b@gmail.com', ['x'])).toContain(String.raw`email = "a\"b@gmail.com"`)
  })
})
