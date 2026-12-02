import { spawn } from 'node:child_process'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { GMAIL_ACCOUNT, mailPaths } from '../engine/config'
import { gmailHimalayaConfig } from './himalaya-config'
import { findCli, findExecutable } from '../engine/probe'
import { failureReason } from './auto-connect'
import { HIMALAYA, installedTool, installTool, runTool, toolsPath } from './tools'

const MAILCRAWL = 'mailcrawl'
const MAILCRAWL_PACKAGE = '@nomadamas/mailcrawl'
/** The mailcrawl release whose himalaya calls Quoba checked against himalaya 2.2.1 (see HIMALAYA). */
const MAILCRAWL_VERSION = '0.3.2'
/** The OS secret store entry (macOS Keychain, Linux Secret Service) holding the app password. */
const SECRET_SERVICE = 'quoba-gmail'

const INSTALL_TIMEOUT_MS = 10 * 60_000
const LOGIN_TIMEOUT_MS = 60_000
const FIRST_SYNC_TIMEOUT_MS = 30 * 60_000

/** An error carrying the command's stderr, which `failureReason` shows to the user. */
function commandError(message: string, stderr: string): Error {
  return Object.assign(new Error(message), { stderr })
}

/** Runs a command without a shell (unless asked), optionally feeding `input` on stdin. */
function run(
  command: string,
  args: string[],
  options: { input?: string; env?: NodeJS.ProcessEnv; timeoutMs: number; shell?: boolean }
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: options.env ?? process.env,
      shell: options.shell ?? false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), options.timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')))
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(commandError(error.message, stderr))
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      if (code === 0) resolve({ stdout, stderr })
      else reject(commandError(`${command} exited with ${signal ?? code}`, stderr))
    })
    child.stdin.end(options.input ?? '')
  })
}

/** Quoba's environment with its tools folder first on PATH (one spelling only, as on Windows). */
function toolsEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const current = process.env.PATH ?? process.env.Path ?? ''
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH')),
    ...extra,
    PATH: toolsPath(current)
  }
}

/** How to start mailcrawl: its binary, or on Windows Node with the npm package's script. */
function mailcrawlCommand(env: NodeJS.ProcessEnv): { command: string; prefix: string[] } | undefined {
  const path = findCli(MAILCRAWL, MAILCRAWL_PACKAGE, env)
  if (!path) return undefined
  if (process.platform === 'win32' && !path.toLowerCase().endsWith('.exe')) {
    const node = findExecutable('node', env, 'win32')
    return node ? { command: node, prefix: [path] } : undefined
  }
  return { command: path, prefix: [] }
}

/** Installs mailcrawl with npm when it is missing. mailcrawl needs Node 24 or later. */
async function ensureMailcrawl(env: NodeJS.ProcessEnv): Promise<{ command: string; prefix: string[] }> {
  const found = mailcrawlCommand(env)
  if (found) return found
  // npm is a .cmd script on Windows, which only a shell can start; the arguments are fixed.
  await run('npm', ['install', '-g', `${MAILCRAWL_PACKAGE}@${MAILCRAWL_VERSION}`], {
    env,
    timeoutMs: INSTALL_TIMEOUT_MS,
    shell: process.platform === 'win32'
  }).catch((error: unknown) => {
    throw new Error('mail-needs-node', { cause: error })
  })
  const installed = mailcrawlCommand(env)
  if (!installed) throw new Error('mail-needs-node')
  return installed
}

const POWERSHELL = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
)

/** A PowerShell single-quoted string. */
const psQuote = (value: string): string => `'${value.replaceAll("'", "''")}'`

/** Where a password waits until Gmail accepts it, and where the one in use is kept. */
type Slot = 'pending' | 'active'

/** The Windows file holding a slot's DPAPI-encrypted password. */
const passwordFile = (root: string, slot: Slot): string =>
  join(root, slot === 'active' ? 'gmail-password.bin' : 'gmail-password.pending.bin')

/**
 * Stores the app password in the OS's own secret store under `slot` and returns the command that
 * prints it, which himalaya runs whenever it signs in. The password never appears in a file in
 * plain text or in a process's arguments: Windows encrypts it with DPAPI for this user, macOS
 * keeps it in the Keychain, Linux in the Secret Service, each fed through stdin.
 */
async function storePassword(password: string, root: string, slot: Slot): Promise<string[]> {
  if (process.platform === 'win32') {
    const file = passwordFile(root, slot)
    await run(
      POWERSHELL,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$p = [Console]::In.ReadToEnd(); ConvertTo-SecureString $p -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:QUOBA_SECRET_FILE -Encoding ascii'
      ],
      { input: password, env: { ...process.env, QUOBA_SECRET_FILE: file }, timeoutMs: LOGIN_TIMEOUT_MS }
    )
    return [
      POWERSHELL,
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$s = Get-Content -LiteralPath ${psQuote(file)} | ConvertTo-SecureString; [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)))`
    ]
  }
  if (process.platform === 'darwin') {
    // `security -i` reads its command from stdin, so the password is not in any process's
    // arguments. Safe to quote: app passwords are letters and digits only (checked by the caller).
    await run('/usr/bin/security', ['-i'], {
      input: `add-generic-password -U -s ${SECRET_SERVICE} -a ${slot} -w "${password}"\n`,
      timeoutMs: LOGIN_TIMEOUT_MS
    })
    return ['/usr/bin/security', 'find-generic-password', '-s', SECRET_SERVICE, '-a', slot, '-w']
  }
  await run('secret-tool', ['store', '--label=Quoba Gmail', 'service', SECRET_SERVICE, 'account', slot], {
    input: password,
    timeoutMs: LOGIN_TIMEOUT_MS
  })
  return ['secret-tool', 'lookup', 'service', SECRET_SERVICE, 'account', slot]
}

/** Removes the waiting password; it is only ever a copy of one being tried. */
async function clearPending(root: string): Promise<void> {
  if (process.platform === 'win32') {
    rmSync(passwordFile(root, 'pending'), { force: true })
    return
  }
  const [command, args] =
    process.platform === 'darwin'
      ? ['/usr/bin/security', ['delete-generic-password', '-s', SECRET_SERVICE, '-a', 'pending']]
      : ['secret-tool', ['clear', 'service', SECRET_SERVICE, 'account', 'pending']]
  await run(command as string, args as string[], { timeoutMs: LOGIN_TIMEOUT_MS }).catch(() => undefined)
}

/** Writes a file beside its target, then renames it, so a reader never sees half of it. */
function writeAtomic(path: string, content: string): void {
  const partial = `${path}.partial`
  writeFileSync(partial, content, { mode: 0o600 })
  renameSync(partial, path)
}

/** Google's app passwords are 16 letters; allow some slack, but nothing that needs quoting. */
const APP_PASSWORD = /^[A-Za-z0-9]{8,64}$/

/**
 * Connects a Gmail account with an app password: installs mailcrawl and himalaya when needed and
 * checks that Gmail accepts the sign-in with a trial config and password. Only then do they replace
 * the ones in use, so a failed attempt leaves an earlier connection working as it was. When the
 * address changed, the previous account's archived mail is removed. Throws
 * `gmail-login-failed: <reason>` when Gmail refuses, and `mail-needs-node` when mailcrawl is missing
 * and npm cannot install it.
 */
export async function connectGmail(
  email: string,
  appPassword: string,
  previousEmail?: string
): Promise<void> {
  // Google shows app passwords in groups of four; the spaces are not part of it.
  const password = appPassword.replace(/\s+/g, '')
  if (!APP_PASSWORD.test(password)) throw new Error('gmail-login-failed: not an app password')
  const { archive, himalayaConfig } = mailPaths(app.getPath('userData'))
  const root = dirname(himalayaConfig)
  mkdirSync(root, { recursive: true })
  await ensureMailcrawl(toolsEnv())
  if (!installedTool(HIMALAYA)) await installTool(HIMALAYA)

  const trialConfig = join(root, 'himalaya.pending.toml')
  try {
    writeAtomic(trialConfig, gmailHimalayaConfig(email, await storePassword(password, root, 'pending')))
    await runTool(
      HIMALAYA,
      ['-c', trialConfig, '-a', GMAIL_ACCOUNT, 'envelope', 'list', '--page-size', '1', '--json'],
      LOGIN_TIMEOUT_MS
    ).catch((error: unknown) => {
      // Only the message crosses IPC: keep himalaya's reason in it for the screen to show.
      throw new Error(`gmail-login-failed: ${failureReason(error)}`, { cause: error })
    })
  } finally {
    rmSync(trialConfig, { force: true })
    await clearPending(root)
  }

  // Accepted: this password and config become the ones in use.
  writeAtomic(himalayaConfig, gmailHimalayaConfig(email, await storePassword(password, root, 'active')))
  // Another account's mail would otherwise stay searchable under this one.
  if (previousEmail && previousEmail.toLowerCase() !== email.toLowerCase()) {
    rmSync(archive, { recursive: true, force: true })
  }
}

/**
 * First import of the inbox into Quoba's mail archive, so search has mail as soon as the
 * connection is made. Later syncs run with AutoRAG's indexing. Returns the messages added.
 */
export async function syncGmail(): Promise<number> {
  const { archive, himalayaConfig } = mailPaths(app.getPath('userData'))
  mkdirSync(archive, { recursive: true })
  const env = toolsEnv({ MAILCRAWL_DATA_DIR: archive })
  const mailcrawl = mailcrawlCommand(env)
  if (!mailcrawl) throw new Error('mail-needs-node')
  const { stdout } = await run(
    mailcrawl.command,
    [
      ...mailcrawl.prefix,
      'sync',
      '--json',
      '--account',
      GMAIL_ACCOUNT,
      '--mailbox',
      'INBOX',
      '--himalaya-config',
      himalayaConfig
    ],
    { env, timeoutMs: FIRST_SYNC_TIMEOUT_MS }
  )
  try {
    const parsed = JSON.parse(stdout) as { added?: number }
    return typeof parsed.added === 'number' ? parsed.added : 0
  } catch {
    return 0
  }
}
