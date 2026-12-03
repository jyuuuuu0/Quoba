/**
 * Sources Quoba can install and import by itself: their companion CLI reads the desktop app's
 * local cache, so no token, export or terminal is needed.
 */
export const AUTO_SOURCES = ['discord', 'telegram', 'slack', 'notion'] as const
export type AutoSourceId = (typeof AUTO_SOURCES)[number]

/** Where each one works: the CLI publishes builds and reads that OS's desktop app. */
export const AUTO_PLATFORMS: Record<AutoSourceId, readonly string[]> = {
  discord: ['win32', 'darwin', 'linux'],
  telegram: ['win32', 'darwin', 'linux'],
  slack: ['darwin', 'linux'],
  notion: ['win32', 'darwin', 'linux']
}

export function isAutoSource(id: string): id is AutoSourceId {
  return (AUTO_SOURCES as readonly string[]).includes(id)
}

export function autoSourcesFor(platform: string): AutoSourceId[] {
  return AUTO_SOURCES.filter((id) => AUTO_PLATFORMS[id].includes(platform))
}

export interface AutoConnectResult {
  source: AutoSourceId
  ok: boolean
  /** Why it did not connect (usually: the desktop app is not installed or never opened). */
  error?: string
}
